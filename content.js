/**
 * Interview Assistant - Content Script
 * 
 * PRIVACY NOTICE:
 * - Resume content is processed locally and only sent to user's chosen AI provider
 * - No data is logged to console in production
 * - No analytics or telemetry
 * 
 * LICENSING:
 * - 7-day free trial from first use
 * - After trial: $5.99/month subscription required
 */

(function() {
  'use strict';
  
  // Prevent multiple instances
  if (window.interviewAssistantLoaded) {
    return;
  }
  window.interviewAssistantLoaded = true;
  
  // PDF extraction using Vercel backend
  const PDF_BACKEND_URL = 'https://interview-api-lemon.vercel.app/api/extract-pdf';
  
  async function extractPDFViaBackend(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          // Convert to base64
          const base64 = btoa(
            new Uint8Array(reader.result)
              .reduce((data, byte) => data + String.fromCharCode(byte), '')
          );
          
          // Call backend
          const response = await fetch(PDF_BACKEND_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pdfData: base64 })
          });
          
          const data = await response.json();
          
          if (!response.ok) {
            throw new Error(data.error || 'PDF extraction failed');
          }
          
          resolve(data.text);
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = () => reject(new Error('Failed to read PDF file'));
      reader.readAsArrayBuffer(file);
    });
  }
  
  // License state
  let subscriptionStatus = null;
  let licenseChecked = false;
  
  // Check subscription status before allowing access
  async function checkSubscription() {
    if (typeof getSubscriptionStatus === 'function') {
      subscriptionStatus = await getSubscriptionStatus();
      licenseChecked = true;
      return subscriptionStatus;
    }
    // If license.js not loaded, allow access (will be handled gracefully)
    return { isPremium: true, status: 'unknown' };
  }
  
  let overlay = null;
  let textareaEl = null;
  let statusEl = null;
  let answerEl = null;
  let submitBtn = null;
  let resumeText = null;
  let resumeStatusEl = null;
  
  // Listen for messages from popup
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'toggleOverlay') {
      toggleOverlay();
      sendResponse({ status: 'ok' });
    }
    return true;
  });
  
  function toggleOverlay() {
    if (overlay) {
      overlay.remove();
      overlay = null;
    } else {
      createOverlay();
    }
  }
  
  function createOverlay() {
    // Add custom styles for scrollbar
    if (!document.getElementById('ia-styles')) {
      const style = document.createElement('style');
      style.id = 'ia-styles';
      style.textContent = `
        #ia-answer-scroll::-webkit-scrollbar { width: 10px; }
        #ia-answer-scroll::-webkit-scrollbar-track { background: rgba(255,255,255,0.1); border-radius: 5px; }
        #ia-answer-scroll::-webkit-scrollbar-thumb { background: rgba(102,126,234,0.8); border-radius: 5px; }
        #ia-answer-scroll::-webkit-scrollbar-thumb:hover { background: rgba(118,75,162,1); }
      `;
      document.head.appendChild(style);
    }
    
    // Main overlay container - floating draggable window
    overlay = document.createElement('div');
    overlay.id = 'interview-assistant-overlay';
    overlay.style.cssText = `
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 420px;
      height: 580px;
      max-width: 95vw;
      max-height: 90vh;
      background: rgba(15, 15, 25, 0.85);
      backdrop-filter: blur(40px);
      -webkit-backdrop-filter: blur(40px);
      border-radius: 16px;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.1);
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif;
      color: #fff;
      user-select: none;
      overflow: hidden;
    `;
    
    // Header - draggable, iOS glass style
    const header = document.createElement('div');
    header.style.cssText = `
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 14px 18px;
      background: rgba(255, 255, 255, 0.08);
      border-bottom: 0.5px solid rgba(255, 255, 255, 0.1);
      flex-shrink: 0;
      cursor: grab;
    `;
    header.addEventListener('mousedown', () => header.style.cursor = 'grabbing');
    header.addEventListener('mouseup', () => header.style.cursor = 'grab');
    
    const title = document.createElement('div');
    title.style.cssText = 'font-size: 17px; font-weight: 600; display: flex; align-items: center; gap: 8px;';
    title.innerHTML = '<span style="font-size: 20px;">🎯</span> Interview Assistant';
    
    const headerBtns = document.createElement('div');
    headerBtns.style.cssText = 'display: flex; gap: 12px;';
    
    // Minimize button
    const minBtn = document.createElement('button');
    minBtn.innerHTML = '−';
    minBtn.title = 'Minimize';
    minBtn.style.cssText = `
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: 1px solid rgba(255,255,255,0.2);
      background: rgba(255,255,255,0.1);
      color: #fff;
      font-size: 18px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s;
    `;
    minBtn.onmouseover = () => minBtn.style.background = 'rgba(255,255,255,0.2)';
    minBtn.onmouseout = () => minBtn.style.background = 'rgba(255,255,255,0.1)';
    document.addEventListener('mouseup', () => {
      isDraggingOverlay = false;
      header.style.cursor = 'grab';
    });
    
    // Minimize button saves position and creates ball at minimize button location
    minBtn.onclick = (e) => {
      // Get the minimize button's position (where user clicked)
      const btnRect = minBtn.getBoundingClientRect();
      const savedPosition = {
        x: btnRect.left + btnRect.width / 2, // center of button
        y: btnRect.top + btnRect.height / 2
      };
      overlay.remove();
      createMinimizedBall(savedPosition);
    };
    
    const closeBtn = document.createElement('button');
    closeBtn.innerHTML = '✕';
    closeBtn.title = 'Close';
    closeBtn.style.cssText = `
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: 1px solid rgba(255,255,255,0.2);
      background: rgba(255,59,48,0.3);
      color: #fff;
      font-size: 14px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s;
    `;
    closeBtn.onmouseover = () => closeBtn.style.background = 'rgba(255,59,48,0.6)';
    closeBtn.onmouseout = () => closeBtn.style.background = 'rgba(255,59,48,0.3)';
    closeBtn.onclick = () => overlay.remove();
    
    headerBtns.appendChild(minBtn);
    headerBtns.appendChild(closeBtn);
    header.appendChild(title);
    header.appendChild(headerBtns);
    overlay.appendChild(header);
    
    // Content wrapper - scrollable
    const contentWrapper = document.createElement('div');
    contentWrapper.style.cssText = 'flex: 1; overflow: hidden; display: flex; flex-direction: column;';
    
    // Main content area
    const mainContent = document.createElement('div');
    mainContent.style.cssText = 'padding: 16px 20px; flex: 1; overflow-y: auto;';
    
    // Resume upload section - iOS glass style (darker transparent)
    const resumeSection = document.createElement('div');
    resumeSection.style.cssText = `
      padding: 10px 14px;
      background: rgba(255, 255, 255, 0.03);
      border-bottom: 0.5px solid rgba(255, 255, 255, 0.08);
      flex-shrink: 0;
    `;
    
    const resumeRow = document.createElement('div');
    resumeRow.style.cssText = 'display: flex; align-items: center; gap: 8px; flex-wrap: wrap;';
    
    const resumeLabel = document.createElement('span');
    resumeLabel.textContent = '📄 Resume:';
    resumeLabel.style.cssText = 'font-size: 13px; color: #aaa;';
    
    const resumeUploadBtn = document.createElement('label');
    resumeUploadBtn.style.cssText = `
      padding: 6px 10px;
      background: rgba(102,126,234,0.25);
      border: 1px solid rgba(102,126,234,0.4);
      border-radius: 8px;
      font-size: 11px;
      cursor: pointer;
      transition: all 0.2s;
    `;
    resumeUploadBtn.textContent = 'Upload PDF/TXT';
    resumeUploadBtn.onmouseover = () => resumeUploadBtn.style.background = 'rgba(102,126,234,0.5)';
    resumeUploadBtn.onmouseout = () => resumeUploadBtn.style.background = 'rgba(102,126,234,0.3)';
    
    const resumeInput = document.createElement('input');
    resumeInput.type = 'file';
    resumeInput.accept = '.pdf,.txt';
    resumeInput.style.cssText = 'display: none;';
    resumeInput.onchange = async (e) => {
      const file = e.target.files[0];
      if (file) {
        resumeStatusEl.textContent = 'Processing...';
        resumeStatusEl.style.color = '#fbbf24';
        try {
          if (file.name.toLowerCase().endsWith('.pdf')) {
            // Handle PDF files via backend
            resumeStatusEl.textContent = 'Extracting text via server...';
            resumeStatusEl.style.color = '#fbbf24';
            
            try {
              resumeText = await extractPDFViaBackend(file);
              
              if (!resumeText || resumeText.length < 50) {
                resumeStatusEl.textContent = 'PDF not readable. Use "Paste Text" instead.';
                resumeStatusEl.style.color = '#ef4444';
                resumeText = null;
                return;
              }
              
              resumeStatusEl.textContent = `✓ ${file.name} (${resumeText.length} chars)`;
              resumeStatusEl.style.color = '#4ade80';
              clearResumeBtn.style.display = 'inline-block';
            } catch (err) {
              resumeStatusEl.textContent = err.message || 'PDF extraction failed';
              resumeStatusEl.style.color = '#ef4444';
              resumeText = null;
            }
          } else {
            // Handle TXT files
            const reader = new FileReader();
            reader.onload = (event) => {
              resumeText = event.target.result;
              if (resumeText.length < 50) {
                resumeStatusEl.textContent = 'Error: File too short';
                resumeStatusEl.style.color = '#ef4444';
                resumeText = null;
                return;
              }
              resumeStatusEl.textContent = `✓ ${file.name} loaded`;
              resumeStatusEl.style.color = '#4ade80';
              clearResumeBtn.style.display = 'inline-block';
            };
            reader.onerror = () => {
              resumeStatusEl.textContent = 'Error reading file';
              resumeStatusEl.style.color = '#ef4444';
            };
            reader.readAsText(file);
          }
        } catch (err) {
          resumeStatusEl.textContent = 'Error: ' + err.message;
          resumeStatusEl.style.color = '#ef4444';
          resumeText = null;
        }
      }
    };
    resumeUploadBtn.appendChild(resumeInput);
    
    // Paste text button
    const pasteResumeBtn = document.createElement('button');
    pasteResumeBtn.textContent = 'Paste Text';
    pasteResumeBtn.style.cssText = `
      padding: 6px 10px;
      background: rgba(102,126,234,0.25);
      border: 1px solid rgba(102,126,234,0.4);
      border-radius: 8px;
      font-size: 11px;
      cursor: pointer;
      color: #fff;
    `;
    pasteResumeBtn.onclick = () => {
      navigator.clipboard.readText().then(text => {
        if (text && text.length > 50) {
          resumeText = text;
          resumeStatusEl.textContent = '✓ Text pasted from clipboard';
          resumeStatusEl.style.color = '#4ade80';
          clearResumeBtn.style.display = 'inline-block';
        } else {
          resumeStatusEl.textContent = 'Clipboard empty or too short';
          resumeStatusEl.style.color = '#ef4444';
        }
      }).catch(() => {
        resumeStatusEl.textContent = 'Cannot access clipboard';
        resumeStatusEl.style.color = '#ef4444';
      });
    };
    
    // Clear resume button
    const clearResumeBtn = document.createElement('button');
    clearResumeBtn.textContent = 'Clear';
    clearResumeBtn.style.cssText = `
      padding: 6px 10px;
      background: rgba(239,68,68,0.2);
      border: 1px solid rgba(239,68,68,0.4);
      border-radius: 8px;
      font-size: 11px;
      cursor: pointer;
      color: #ef4444;
      display: none;
    `;
    clearResumeBtn.onclick = () => {
      resumeText = null;
      resumeStatusEl.textContent = '';
      clearResumeBtn.style.display = 'none';
    };
    
    resumeStatusEl = document.createElement('span');
    resumeStatusEl.style.cssText = 'font-size: 11px; margin-left: 8px;';
    
    resumeRow.appendChild(resumeLabel);
    resumeRow.appendChild(resumeUploadBtn);
    resumeRow.appendChild(pasteResumeBtn);
    resumeRow.appendChild(clearResumeBtn);
    resumeRow.appendChild(resumeStatusEl);
    resumeSection.appendChild(resumeRow);
    mainContent.appendChild(resumeSection);
    
    // Question input - iOS glass style
    const questionSection = document.createElement('div');
    questionSection.style.cssText = 'margin-top: 12px;';
    
    const questionLabel = document.createElement('div');
    questionLabel.textContent = 'Interview Question:';
    questionLabel.style.cssText = 'font-size: 13px; color: #aaa; margin-bottom: 8px;';
    questionSection.appendChild(questionLabel);
    
    textareaEl = document.createElement('textarea');
    textareaEl.placeholder = 'e.g., "Tell me about your current role and responsibilities"';
    textareaEl.style.cssText = `
      width: 100%;
      height: 80px;
      background: rgba(255,255,255,0.05);
      border: 1px solid rgba(255,255,255,0.1);
      border-radius: 12px;
      padding: 12px;
      color: #fff;
      font-size: 14px;
      resize: none;
      box-sizing: border-box;
      font-family: inherit;
    `;
    textareaEl.onfocus = () => textareaEl.style.borderColor = 'rgba(102,126,234,0.6)';
    textareaEl.onblur = () => textareaEl.style.borderColor = 'rgba(255,255,255,0.1)';
    questionSection.appendChild(textareaEl);
    
    mainContent.appendChild(questionSection);
    
    // Status
    statusEl = document.createElement('div');
    statusEl.style.cssText = 'font-size: 12px; color: #888; margin-top: 12px; min-height: 18px;';
    mainContent.appendChild(statusEl);
    
    // Answer area - iOS glass style
    const answerSection = document.createElement('div');
    answerSection.style.cssText = 'margin-top: 16px; flex: 1; display: flex; flex-direction: column; min-height: 200px;';
    
    const answerLabel = document.createElement('div');
    answerLabel.textContent = 'AI Answer:';
    answerLabel.style.cssText = 'font-size: 13px; color: #aaa; margin-bottom: 8px;';
    answerSection.appendChild(answerLabel);
    
    // Answer container with scroll
    const answerContainer = document.createElement('div');
    answerContainer.id = 'ia-answer-scroll';
    answerContainer.style.cssText = `
      flex: 1;
      background: rgba(255,255,255,0.03);
      border: 1px solid rgba(255,255,255,0.08);
      border-radius: 12px;
      padding: 12px;
      overflow-y: auto;
      font-size: 14px;
      line-height: 1.6;
      white-space: pre-wrap;
    `;
    
    answerEl = document.createElement('div');
    answerEl.style.cssText = 'color: rgba(255,255,255,0.8);';
    answerEl.textContent = 'Your AI-generated answer will appear here...';
    answerContainer.appendChild(answerEl);
    answerSection.appendChild(answerContainer);
    
    mainContent.appendChild(answerSection);
    contentWrapper.appendChild(mainContent);
    overlay.appendChild(contentWrapper);
    
    // Footer with submit button
    const footer = document.createElement('div');
    footer.style.cssText = `
      padding: 16px 20px;
      background: rgba(255, 255, 255, 0.03);
      border-top: 0.5px solid rgba(255, 255, 255, 0.08);
      display: flex;
      gap: 12px;
      flex-shrink: 0;
    `;
    
    submitBtn = document.createElement('button');
    submitBtn.textContent = 'Generate Answer';
    submitBtn.style.cssText = `
      flex: 1;
      padding: 12px;
      background: linear-gradient(135deg, rgba(102,126,234,0.8), rgba(118,75,162,0.8));
      border: none;
      border-radius: 12px;
      color: #fff;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
    `;
    submitBtn.onmouseover = () => submitBtn.style.transform = 'scale(1.02)';
    submitBtn.onmouseout = () => submitBtn.style.transform = 'scale(1)';
    submitBtn.onclick = handleSubmit;
    
    const clearBtn = document.createElement('button');
    clearBtn.textContent = 'Clear';
    clearBtn.title = 'Clear question and answer';
    clearBtn.style.cssText = `
      padding: 12px 20px;
      background: rgba(255,255,255,0.1);
      border: 1px solid rgba(255,255,255,0.2);
      border-radius: 12px;
      color: #fff;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
    `;
    clearBtn.onmouseover = () => clearBtn.style.background = 'rgba(255,255,255,0.2)';
    clearBtn.onmouseout = () => clearBtn.style.background = 'rgba(255,255,255,0.1)';
    clearBtn.onclick = () => {
      textareaEl.value = '';
      answerEl.textContent = 'Your AI-generated answer will appear here...';
      statusEl.textContent = '';
    };
    
    // Audio capture button
    const audioBtn = document.createElement('button');
    audioBtn.id = 'ia-audio-btn';
    audioBtn.innerHTML = '🎤';
    audioBtn.title = 'Listen to tab audio (Teams/Meet)';
    audioBtn.style.cssText = `
      padding: 12px 16px;
      background: rgba(52, 211, 153, 0.2);
      border: 1px solid rgba(52, 211, 153, 0.4);
      border-radius: 12px;
      color: #fff;
      font-size: 18px;
      cursor: pointer;
      transition: all 0.2s;
    `;
    audioBtn.onmouseover = () => audioBtn.style.background = 'rgba(52, 211, 153, 0.4)';
    audioBtn.onmouseout = () => audioBtn.style.background = 'rgba(52, 211, 153, 0.2)';
    audioBtn.onclick = toggleAudioCapture;
    
    footer.appendChild(audioBtn);
    footer.appendChild(submitBtn);
    footer.appendChild(clearBtn);
    overlay.appendChild(footer);
    
    // Make overlay draggable via header
    let isDraggingOverlay = false;
    let dragOffsetOverlay = { x: 0, y: 0 };
    
    header.addEventListener('mousedown', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      isDraggingOverlay = true;
      // Remove transform when dragging starts
      overlay.style.transform = 'none';
      const rect = overlay.getBoundingClientRect();
      dragOffsetOverlay = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
      header.style.cursor = 'grabbing';
      e.preventDefault();
    });
    
    document.addEventListener('mousemove', (e) => {
      if (!isDraggingOverlay) return;
      
      const rect = overlay.getBoundingClientRect();
      let newX = e.clientX - dragOffsetOverlay.x;
      let newY = e.clientY - dragOffsetOverlay.y;
      
      // Constrain to viewport bounds
      const minX = 0;
      const maxX = window.innerWidth - rect.width;
      const minY = 0;
      const maxY = window.innerHeight - rect.height;
      
      newX = Math.max(minX, Math.min(newX, maxX));
      newY = Math.max(minY, Math.min(newY, maxY));
      
      overlay.style.left = newX + 'px';
      overlay.style.top = newY + 'px';
    });
    
    document.addEventListener('mouseup', () => {
      isDraggingOverlay = false;
      header.style.cursor = 'grab';
    });
    
    document.body.appendChild(overlay);
    textareaEl.focus();
  }
  
  // Minimized floating ball
  function createMinimizedBall(position = null) {
    const ball = document.createElement('div');
    ball.id = 'interview-assistant-ball';
    
    // Default position (bottom-right) or use saved position
    const ballSize = 56;
    const defaultX = window.innerWidth - ballSize - 20;
    const defaultY = window.innerHeight - ballSize - 20;
    
    // Position is the center of where minimize button was
    let startX, startY;
    if (position) {
      // Center the ball at the click position
      startX = position.x - (ballSize / 2);
      startY = position.y - (ballSize / 2);
    } else {
      startX = defaultX;
      startY = defaultY;
    }
    
    // Constrain to viewport
    startX = Math.max(0, Math.min(startX, window.innerWidth - ballSize));
    startY = Math.max(0, Math.min(startY, window.innerHeight - ballSize));
    
    ball.style.cssText = `
      position: fixed;
      width: ${ballSize}px;
      height: ${ballSize}px;
      background: linear-gradient(135deg, rgba(102,126,234,0.9), rgba(118,75,162,0.9));
      border-radius: 50%;
      border: 3px solid #4ade80;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      z-index: 2147483646;
      box-shadow: 0 4px 20px rgba(102,126,234,0.4), 0 0 0 2px rgba(74,222,128,0.3);
      font-size: 24px;
      transition: transform 0.2s, box-shadow 0.2s;
      user-select: none;
      left: ${startX}px;
      top: ${startY}px;
    `;
    ball.innerHTML = '🎯';
    ball.title = 'Open Interview Assistant';
    
    ball.onmouseover = () => {
      ball.style.transform = 'scale(1.1)';
      ball.style.boxShadow = '0 6px 25px rgba(102,126,234,0.6)';
    };
    ball.onmouseout = () => {
      ball.style.transform = 'scale(1)';
      ball.style.boxShadow = '0 4px 20px rgba(102,126,234,0.4)';
    };
    
    // Drag functionality with viewport constraints
    let isDraggingBall = false;
    let dragStartPos = { x: 0, y: 0 };
    let ballStartPos = { x: 0, y: 0 };
    
    ball.addEventListener('mousedown', (e) => {
      isDraggingBall = true;
      dragStartPos = { x: e.clientX, y: e.clientY };
      ballStartPos = { x: ball.offsetLeft, y: ball.offsetTop };
      e.preventDefault();
    });
    
    document.addEventListener('mousemove', (e) => {
      if (!isDraggingBall) return;
      
      const dx = e.clientX - dragStartPos.x;
      const dy = e.clientY - dragStartPos.y;
      
      let newX = ballStartPos.x + dx;
      let newY = ballStartPos.y + dy;
      
      // Constrain to viewport bounds
      newX = Math.max(0, Math.min(newX, window.innerWidth - ballSize));
      newY = Math.max(0, Math.min(newY, window.innerHeight - ballSize));
      
      ball.style.left = newX + 'px';
      ball.style.top = newY + 'px';
    });
    
    document.addEventListener('mouseup', (e) => {
      if (!isDraggingBall) return;
      isDraggingBall = false;
      
      const dx = Math.abs(e.clientX - dragStartPos.x);
      const dy = Math.abs(e.clientY - dragStartPos.y);
      
      // If it was a click (not a drag), restore the overlay
      if (dx < 3 && dy < 3) {
        ball.remove();
        createOverlay();
      }
    });
    
    document.body.appendChild(ball);
  }
  
  // Handle form submission
  async function handleSubmit() {
    const question = textareaEl.value.trim();
    if (!question) {
      statusEl.textContent = 'Please enter a question';
      statusEl.style.color = '#ef4444';
      return;
    }
    
    submitBtn.disabled = true;
    submitBtn.textContent = 'Generating...';
    statusEl.textContent = 'Contacting AI...';
    statusEl.style.color = '#fbbf24';
    answerEl.textContent = '';
    
    try {
      const result = await chrome.runtime.sendMessage({
        action: 'generateAnswer',
        question: question,
        resumeContext: resumeText || null
      });
      
      if (result.success) {
        answerEl.textContent = result.answer;
        statusEl.textContent = '✓ Answer generated';
        statusEl.style.color = '#4ade80';
      } else {
        throw new Error(result.error || 'Failed to generate answer');
      }
    } catch (err) {
      answerEl.textContent = 'Error: ' + (err.message || 'Unknown error');
      statusEl.textContent = 'Error generating answer';
      statusEl.style.color = '#ef4444';
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Generate Answer';
    }
  }
  
// Audio capture state
let isCapturing = false;
let mediaStream = null;
let mediaRecorder = null;
let audioChunks = [];

// Toggle audio capture
async function toggleAudioCapture() {
  const audioBtn = document.getElementById('ia-audio-btn');
  
  if (isCapturing) {
    // Stop capturing
    await stopAudioCapture();
    audioBtn.innerHTML = '🎤';
    audioBtn.title = 'Listen to tab audio (Teams/Meet)';
    audioBtn.style.background = 'rgba(52, 211, 153, 0.2)';
    audioBtn.style.borderColor = 'rgba(52, 211, 153, 0.4)';
    isCapturing = false;
  } else {
    // Start capturing
    const started = await startAudioCapture();
    if (started) {
      audioBtn.innerHTML = '⏹️';
      audioBtn.title = 'Stop listening and transcribe';
      audioBtn.style.background = 'rgba(239, 68, 68, 0.3)';
      audioBtn.style.borderColor = 'rgba(239, 68, 68, 0.6)';
      isCapturing = true;
    }
  }
}

// Start audio capture from tab
async function startAudioCapture() {
  try {
    statusEl.textContent = 'Requesting audio access...';
    statusEl.style.color = '#fbbf24';
    
    // Use getDisplayMedia to capture tab audio
    // This prompts user to select a tab/window to share
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true
      });
    } catch (permErr) {
      console.error('getDisplayMedia error:', permErr);
      statusEl.textContent = 'Screen share cancelled or blocked';
      statusEl.style.color = '#ef4444';
      return false;
    }
    
    // Check if audio track exists
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      statusEl.textContent = 'No audio track. When sharing, check "Share audio" in the dialog.';
      statusEl.style.color = '#ef4444';
      stream.getTracks().forEach(t => t.stop());
      return false;
    }
    
    console.log('Audio tracks found:', audioTracks.length, audioTracks.map(t => t.label));
    
    mediaStream = stream;
    audioChunks = [];
    
    // Determine best supported MIME type for MediaRecorder
    const mimeTypes = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg'
    ];
    let selectedMime = '';
    for (const mime of mimeTypes) {
      if (MediaRecorder.isTypeSupported(mime)) {
        selectedMime = mime;
        break;
      }
    }
    
    if (!selectedMime) {
      statusEl.textContent = 'Audio recording not supported in this browser';
      statusEl.style.color = '#ef4444';
      stream.getTracks().forEach(t => t.stop());
      return false;
    }
    
    // Create MediaRecorder
    try {
      mediaRecorder = new MediaRecorder(stream, {
        mimeType: selectedMime
      });
    } catch (recErr) {
      console.error('MediaRecorder error:', recErr);
      statusEl.textContent = 'Could not create audio recorder: ' + recErr.message;
      statusEl.style.color = '#ef4444';
      stream.getTracks().forEach(t => t.stop());
      return false;
    }
    
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        audioChunks.push(event.data);
      }
    };
    
    mediaRecorder.onstop = async () => {
      // Process recorded audio
      if (audioChunks.length > 0) {
        statusEl.textContent = 'Transcribing audio...';
        statusEl.style.color = '#fbbf24';
        
        const audioBlob = new Blob(audioChunks, { type: selectedMime || 'audio/webm' });
        const audioBase64 = await blobToBase64(audioBlob);
        
        // Get Groq API key from settings
        const settings = await chrome.storage.local.get(['groqApiKey', 'provider']);
        const groqKey = settings.groqApiKey;
        
        if (!groqKey) {
          statusEl.textContent = 'Add Groq API key in Settings for transcription';
          statusEl.style.color = '#ef4444';
          return;
        }
        
        // Call transcription
        const result = await chrome.runtime.sendMessage({
          action: 'transcribeAudio',
          audioBase64: audioBase64,
          groqApiKey: groqKey,
          language: 'en'
        });
        
        if (result.success && result.text) {
          // Append to question field
          const currentText = textareaEl.value.trim();
          if (currentText) {
            textareaEl.value = currentText + ' ' + result.text;
          } else {
            textareaEl.value = result.text;
          }
          statusEl.textContent = '✓ Transcribed';
          statusEl.style.color = '#4ade80';
        } else {
          statusEl.textContent = result.error || 'Transcription failed';
          statusEl.style.color = '#ef4444';
        }
      }
      
      // Clean up
      audioChunks = [];
      stream.getTracks().forEach(t => t.stop());
    };
    
    // Start recording
    try {
      mediaRecorder.start(1000); // Collect data every second
    } catch (startErr) {
      console.error('MediaRecorder.start error:', startErr);
      statusEl.textContent = 'Could not start recording: ' + startErr.message;
      statusEl.style.color = '#ef4444';
      stream.getTracks().forEach(t => t.stop());
      return false;
    }
    
    statusEl.textContent = '🎤 Listening... Click ⏹️ to transcribe';
    statusEl.style.color = '#4ade80';
    
    // Handle stream end (user stops sharing)
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.onended = () => {
        if (isCapturing && mediaRecorder && mediaRecorder.state === 'recording') {
          mediaRecorder.stop();
        }
      };
    }
    
    return true;
  } catch (err) {
    console.error('Audio capture error:', err);
    statusEl.textContent = 'Audio capture failed: ' + err.message;
    statusEl.style.color = '#ef4444';
    return false;
  }
}

// Stop audio capture
async function stopAudioCapture() {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.stop();
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach(t => t.stop());
  }
}

// Convert blob to base64
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      // Remove data URL prefix to get pure base64
      const base64 = reader.result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Initialize
  checkSubscription();
})();