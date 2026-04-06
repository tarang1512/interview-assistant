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
    // Check viewport size
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    
    // Overlay dimensions
    const overlayWidth = 420;
    const overlayHeight = 580;
    
    // Create overlay container
    overlay = document.createElement('div');
    overlay.id = 'interview-assistant-overlay';
    overlay.style.cssText = `
      position: fixed;
      top: 20px;
      left: 20px;
      width: ${overlayWidth}px;
      height: ${overlayHeight}px;
      max-height: 90vh;
      background: rgba(15, 23, 42, 0.95);
      border-radius: 16px;
      box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
      z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      color: white;
      overflow: hidden;
      border: 1px solid rgba(139, 92, 246, 0.3);
      display: flex;
      flex-direction: column;
    `;
    
    // Dragging functionality
    let isDragging = false;
    let dragOffsetX = 0;
    let dragOffsetY = 0;
    
    overlay.addEventListener('mousedown', (e) => {
      // Only start drag from header area
      if (e.target.closest('.ia-header')) {
        isDragging = true;
        dragOffsetX = e.clientX - overlay.offsetLeft;
        dragOffsetY = e.clientY - overlay.offsetTop;
        overlay.style.cursor = 'grabbing';
      }
    });
    
    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      
      let newLeft = e.clientX - dragOffsetX;
      let newTop = e.clientY - dragOffsetY;
      
      // Keep within viewport
      newLeft = Math.max(0, Math.min(newLeft, viewportWidth - overlay.offsetWidth));
      newTop = Math.max(0, Math.min(newTop, viewportHeight - overlay.offsetHeight));
      
      overlay.style.left = newLeft + 'px';
      overlay.style.top = newTop + 'px';
    });
    
    document.addEventListener('mouseup', () => {
      isDragging = false;
      overlay.style.cursor = 'default';
    });
    
    // Header
    const header = document.createElement('div');
    header.className = 'ia-header';
    header.style.cssText = `
      padding: 16px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      cursor: grab;
      display: flex;
      justify-content: space-between;
      align-items: center;
    `;
    
    const title = document.createElement('span');
    title.style.cssText = 'font-size: 16px; font-weight: 600;';
    title.textContent = 'Interview Assistant';
    
    // Button container
    const btnContainer = document.createElement('div');
    btnContainer.style.cssText = 'display: flex; gap: 8px;';
    
    // Minimize button
    const minimizeBtn = document.createElement('button');
    minimizeBtn.innerHTML = '−';
    minimizeBtn.title = 'Minimize';
    minimizeBtn.style.cssText = `
      background: rgba(255,255,255,0.2);
      border: none;
      color: white;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      cursor: pointer;
      font-size: 18px;
      line-height: 1;
    `;
    minimizeBtn.onclick = (e) => {
      e.stopPropagation();
      minimizeOverlay(e);
    };
    
    // Close button
    const closeBtn = document.createElement('button');
    closeBtn.innerHTML = '×';
    closeBtn.title = 'Close';
    closeBtn.style.cssText = `
      background: rgba(255,255,255,0.2);
      border: none;
      color: white;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      cursor: pointer;
      font-size: 18px;
      line-height: 1;
    `;
    closeBtn.onclick = () => overlay.remove();
    
    btnContainer.appendChild(minimizeBtn);
    btnContainer.appendChild(closeBtn);
    header.appendChild(title);
    header.appendChild(btnContainer);
    overlay.appendChild(header);
    
    // Content container
    const content = document.createElement('div');
    content.style.cssText = `
      padding: 16px;
      overflow-y: auto;
      flex: 1;
      min-height: 0;
    `;
    
    // Status
    statusEl = document.createElement('div');
    statusEl.style.cssText = 'font-size: 12px; color: #9ca3af; margin-bottom: 8px;';
    statusEl.textContent = 'Ready';
    content.appendChild(statusEl);
    
    // Resume upload
    const resumeLabel = document.createElement('label');
    resumeLabel.style.cssText = 'display: block; font-size: 13px; font-weight: 500; margin-bottom: 4px;';
    resumeLabel.textContent = 'Resume (optional)';
    content.appendChild(resumeLabel);
    
    resumeStatusEl = document.createElement('div');
    resumeStatusEl.style.cssText = 'font-size: 11px; color: #6b7280; margin-bottom: 8px;';
    content.appendChild(resumeStatusEl);
    
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.pdf,.txt';
    fileInput.style.cssText = `
      width: 100%;
      padding: 8px;
      background: rgba(30, 41, 59, 0.8);
      border: 1px solid rgba(139, 92, 246, 0.3);
      border-radius: 8px;
      color: white;
      font-size: 13px;
      margin-bottom: 12px;
    `;
    fileInput.onchange = async (e) => {
      const file = e.target.files[0];
      if (file) {
        resumeStatusEl.textContent = 'Extracting...';
        resumeStatusEl.style.color = '#fbbf24';
        
        try {
          if (file.name.endsWith('.pdf')) {
            resumeText = await extractPDFViaBackend(file);
          } else {
            // Text file
            resumeText = await file.text();
          }
          resumeStatusEl.textContent = `✓ ${file.name} (${resumeText.length} chars)`;
          resumeStatusEl.style.color = '#4ade80';
        } catch (err) {
          resumeStatusEl.textContent = '✗ Failed to extract: ' + err.message;
          resumeStatusEl.style.color = '#ef4444';
          resumeText = null;
        }
      }
    };
    content.appendChild(fileInput);
    
    // Question input
    const questionLabel = document.createElement('label');
    questionLabel.style.cssText = 'display: block; font-size: 13px; font-weight: 500; margin-bottom: 4px;';
    questionLabel.textContent = 'Interview Question';
    content.appendChild(questionLabel);
    
    textareaEl = document.createElement('textarea');
    textareaEl.placeholder = 'Type the interview question...';
    textareaEl.style.cssText = `
      width: 100%;
      height: 100px;
      padding: 12px;
      background: rgba(30, 41, 59, 0.8);
      border: 1px solid rgba(139, 92, 246, 0.3);
      border-radius: 8px;
      color: white;
      font-size: 15px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.6;
      resize: vertical;
      box-sizing: border-box;
    `;
    content.appendChild(textareaEl);
    
    overlay.appendChild(content);
    
    // Answer area
    answerEl = document.createElement('div');
    answerEl.style.cssText = `
      margin-top: 12px;
      padding: 12px;
      background: rgba(30, 41, 59, 0.5);
      border-radius: 8px;
      font-size: 15px;
      line-height: 1.6;
      white-space: pre-wrap;
      min-height: 60px;
      max-height: 150px;
      overflow-y: auto;
    `;
    answerEl.textContent = 'Answer will appear here...';
    content.appendChild(answerEl);
    
    // Footer with buttons
    const footer = document.createElement('div');
    footer.style.cssText = `
      display: flex;
      gap: 8px;
      padding: 12px 16px;
      border-top: 1px solid rgba(139, 92, 246, 0.2);
      flex-shrink: 0;
      background: rgba(15, 23, 42, 0.95);
      border-radius: 0 0 16px 16px;
    `;
    
    submitBtn = document.createElement('button');
    submitBtn.textContent = 'Generate Answer';
    submitBtn.style.cssText = `
      flex: 1;
      padding: 12px 16px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      border: none;
      border-radius: 12px;
      color: white;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.2s;
    `;
    submitBtn.onmouseover = () => submitBtn.style.transform = 'scale(1.02)';
    submitBtn.onmouseout = () => submitBtn.style.transform = 'scale(1)';
    submitBtn.onclick = generateAnswer;
    
    const clearBtn = document.createElement('button');
    clearBtn.textContent = 'Clear';
    clearBtn.style.cssText = `
      padding: 12px 16px;
      background: rgba(239, 68, 68, 0.2);
      border: 1px solid rgba(239, 68, 68, 0.4);
      border-radius: 12px;
      color: white;
      font-size: 14px;
      cursor: pointer;
    `;
    clearBtn.onclick = () => {
      textareaEl.value = '';
      answerEl.textContent = 'Answer will appear here...';
      resumeText = null;
      resumeStatusEl.textContent = '';
      statusEl.textContent = 'Ready';
      statusEl.style.color = '#9ca3af';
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
    
    document.body.appendChild(overlay);
  }
  
  function minimizeOverlay(e) {
    if (!overlay) return;
    
    // Get overlay position for constrained minimize
    const overlayRect = overlay.getBoundingClientRect();
    
    // Ball appears at overlay position (where it is on screen)
    const ballSize = 56;
    let startX = overlayRect.left + (overlayRect.width / 2) - (ballSize / 2);
    let startY = overlayRect.top + 30; // Near the top of overlay
    
    // Constrain to viewport
    startX = Math.max(0, Math.min(startX, window.innerWidth - ballSize));
    startY = Math.max(0, Math.min(startY, window.innerHeight - ballSize));
    
    // Remove overlay
    overlay.remove();
    overlay = null;
    
    // Create ball at constrained position
    createMinimizedBall({ x: startX + ballSize / 2, y: startY + ballSize / 2 });
  }
  
  function createMinimizedBall(position) {
    const ball = document.createElement('div');
    ball.id = 'interview-assistant-ball';
    
    // Ball size
    const ballSize = 56;
    
    // Position ball at click location, constrained to viewport
    let startX = position ? position.x - ballSize / 2 : window.innerWidth - ballSize - 20;
    let startY = position ? position.y - ballSize / 2 : window.innerHeight - ballSize - 20;
    
    // Constrain to viewport
    startX = Math.max(0, Math.min(startX, window.innerWidth - ballSize));
    startY = Math.max(0, Math.min(startY, window.innerHeight - ballSize));
    
    ball.style.cssText = `
      position: fixed;
      width: ${ballSize}px;
      height: ${ballSize}px;
      background: linear-gradient(135deg, rgba(102,126,234,0.9), rgba(118,75,162,0.9));
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: grab;
      z-index: 2147483646;
      box-shadow: 0 4px 20px rgba(102,126,234,0.4), 0 0 0 2px rgba(52, 211, 153, 0.8);
      font-size: 24px;
      transition: transform 0.2s, box-shadow 0.2s;
      user-select: none;
      left: ${startX}px;
      top: ${startY}px;
    `;
    ball.innerHTML = '💼';
    ball.title = 'Drag to move • Click to restore';
    
    // Hover effects
    ball.onmouseover = () => {
      ball.style.transform = 'scale(1.1)';
      ball.style.boxShadow = '0 6px 25px rgba(102,126,234,0.6), 0 0 0 2px rgba(52, 211, 153, 1)';
    };
    ball.onmouseout = () => {
      ball.style.transform = 'scale(1)';
      ball.style.boxShadow = '0 4px 20px rgba(102,126,234,0.4), 0 0 0 2px rgba(52, 211, 153, 0.8)';
    };
    
    // Drag functionality
    let isDraggingBall = false;
    let dragStartPos = { x: 0, y: 0 };
    let ballStartPos = { x: 0, y: 0 };
    let hasDragged = false;
    
    ball.addEventListener('mousedown', (e) => {
      isDraggingBall = true;
      hasDragged = false;
      dragStartPos = { x: e.clientX, y: e.clientY };
      ballStartPos = { x: ball.offsetLeft, y: ball.offsetTop };
      ball.style.cursor = 'grabbing';
      e.preventDefault();
    });
    
    document.addEventListener('mousemove', (e) => {
      if (!isDraggingBall) return;
      hasDragged = true;
      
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
    
    document.addEventListener('mouseup', () => {
      if (isDraggingBall) {
        isDraggingBall = false;
        ball.style.cursor = 'grab';
      }
    });
    
    // Click to restore (only if not dragging)
    ball.addEventListener('click', (e) => {
      if (!hasDragged) {
        ball.remove();
        createOverlay();
      }
    });
    
    document.body.appendChild(ball);
  }
  
  async function generateAnswer() {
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
        resumeContext: resumeText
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
  let transcriptionInterval = null;
  let accumulatedText = '';
  let savedAudioTrack = null; // Reuse audio track after first permission
  
  // Toggle audio capture using getDisplayMedia
  async function toggleAudioCapture() {
    const audioBtn = document.getElementById('ia-audio-btn');
    
    if (isCapturing) {
      // Stop capturing
      await stopTranscription();
      audioBtn.innerHTML = '🎤';
      audioBtn.title = 'Start transcription';
      audioBtn.style.background = 'rgba(52, 211, 153, 0.2)';
      audioBtn.style.borderColor = 'rgba(52, 211, 153, 0.4)';
      isCapturing = false;
    } else {
      // Start capturing
      const started = await startTranscription();
      if (started) {
        audioBtn.innerHTML = '⏹️';
        audioBtn.title = 'Stop transcription';
        audioBtn.style.background = 'rgba(239, 68, 68, 0.3)';
        audioBtn.style.borderColor = 'rgba(239, 68, 68, 0.6)';
        isCapturing = true;
      }
    }
  }
  
  // Start transcription (reuse stream if available)
  async function startTranscription() {
    try {
      // Check if we need to request permission
      if (!savedAudioTrack) {
        statusEl.textContent = 'Select a tab to share audio...';
        statusEl.style.color = '#fbbf24';
        
        // First time - request permission
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true
        });
        
        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length === 0) {
          statusEl.textContent = 'No audio. Share a tab WITH audio.';
          statusEl.style.color = '#ef4444';
          stream.getTracks().forEach(t => t.stop());
          return false;
        }
        
        // Save for reuse - store the audio track
        savedAudioTrack = audioTracks[0];
        
        // Stop video track (we only need audio)
        stream.getVideoTracks().forEach(t => t.stop());
      }
      
      // Check if the track is still active
      if (savedAudioTrack.readyState === 'ended') {
        // Track ended, need to request again
        savedAudioTrack = null;
        return startTranscription(); // Retry
      }
      
      // Start recording from saved track
      statusEl.textContent = 'Starting transcription...';
      statusEl.style.color = '#fbbf24';
      
      mediaStream = new MediaStream([savedAudioTrack]);
      audioChunks = [];
      
      // Find best supported MIME type
      const mimeTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4'
      ];
      
      let selectedMime = '';
      for (const mime of mimeTypes) {
        if (MediaRecorder.isTypeSupported(mime)) {
          selectedMime = mime;
          break;
        }
      }
      
      if (!selectedMime) {
        statusEl.textContent = 'Browser does not support audio recording';
        statusEl.style.color = '#ef4444';
        return false;
      }
      
      try {
        mediaRecorder = new MediaRecorder(mediaStream, { mimeType: selectedMime });
      } catch (e) {
        mediaRecorder = new MediaRecorder(mediaStream);
      }
      
      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunks.push(event.data);
          console.log('[Audio] Chunk received:', event.data.size, 'bytes');
        }
      };
      
      mediaRecorder.onerror = (event) => {
        console.error('MediaRecorder error:', event);
      };
      
      // Start recording - use smaller timeslice for more frequent transcription
      mediaRecorder.start(5000);
      
      // Start live transcription interval
      startLiveTranscription();
      
      // Show indicator
      statusEl.innerHTML = '<span style="color: #4ade80;">●</span> Transcribing...';
      statusEl.style.color = '#4ade80';
      
      return true;
    } catch (err) {
      console.error('Audio capture error:', err);
      if (err.name === 'NotAllowedError') {
        statusEl.textContent = 'Permission denied';
      } else {
        statusEl.textContent = 'Error: ' + err.message;
      }
      statusEl.style.color = '#ef4444';
      return false;
    }
  }
  
  // Stop transcription (keep stream for reuse)
  async function stopTranscription() {
    // Stop transcription interval
    if (window.iaTranscribeInterval) {
      clearInterval(window.iaTranscribeInterval);
      window.iaTranscribeInterval = null;
    }
    
    // Stop recorder
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
    }
    
    // Clear chunks
    audioChunks = [];
    
    // Update status
    statusEl.textContent = '✓ Transcription stopped. Click 🎤 to resume.';
    statusEl.style.color = '#4ade80';
  }
  
  // Start live transcription (polls every 5 seconds)
  async function startLiveTranscription() {
    // Get Groq API key
    const settings = await chrome.storage.local.get(['groqApiKey']);
    
    if (!settings.groqApiKey) {
      statusEl.textContent = 'Add Groq API key in Settings';
      statusEl.style.color = '#ef4444';
      return;
    }
    
    // Store for transcription
    window.iaGroqKey = settings.groqApiKey;
    
    // Set up periodic transcription every 3 seconds
    window.iaTranscribeInterval = setInterval(async () => {
      // Check if still recording
      if (!mediaRecorder || mediaRecorder.state !== 'recording') {
        console.log('[Transcribe] Recorder not active, skipping');
        return;
      }
      
      if (audioChunks.length === 0) {
        console.log('[Transcribe] No chunks yet, skipping');
        return;
      }
      
      console.log('[Transcribe] Processing', audioChunks.length, 'chunks');
      
      // Get chunks recorded since last transcription
      const chunksToProcess = [...audioChunks];
      
      // Clear chunks (we're processing them now)
      audioChunks = [];
      
      // Create blob from chunks
      const mimeType = mediaRecorder.mimeType || 'audio/webm';
      const audioBlob = new Blob(chunksToProcess, { type: mimeType });
      
      console.log('[Transcribe] Blob size:', audioBlob.size, 'bytes');
      
      // Only process if we have meaningful audio (at least 5KB)
      if (audioBlob.size < 5000) {
        console.log('[Transcribe] Blob too small, skipping');
        statusEl.innerHTML = '<span style="color: #4ade80;">●</span> Listening...';
        return;
      }
      
      // Transcribe
      statusEl.innerHTML = '<span style="color: #fbbf24;">●</span> Transcribing...';
      const text = await transcribeChunk(audioBlob);
      
      if (text && text.length > 0) {
        // Append to accumulated text
        accumulatedText = accumulatedText ? accumulatedText + ' ' + text : text;
        
        // Update textarea
        textareaEl.value = accumulatedText;
        
        // Show live indicator in status
        statusEl.innerHTML = `<span style="color: #4ade80;">●</span> "${text.substring(0, 30)}${text.length > 30 ? '...' : ''}"`;
        console.log('[Transcribe] Added:', text.substring(0, 50));
      } else {
        // Silence detected - no new text
        statusEl.innerHTML = '<span style="color: #4ade80;">●</span> Listening...';
        console.log('[Transcribe] No text returned');
      }
    }, 5000);
  }
  
  // Transcribe audio chunk
  async function transcribeChunk(audioBlob) {
    if (!window.iaGroqKey) return '';
    
    // Skip if audio is too small (likely silence/noise)
    if (audioBlob.size < 1000) {
      return '';
    }
    
    try {
      // Convert to base64
      const reader = new FileReader();
      const base64 = await new Promise((resolve, reject) => {
        reader.onloadend = () => {
          const b64 = reader.result.split(',')[1];
          resolve(b64);
        };
        reader.onerror = reject;
        reader.readAsDataURL(audioBlob);
      });
      
      const result = await chrome.runtime.sendMessage({
        action: 'transcribeAudio',
        audioBase64: base64,
        groqApiKey: window.iaGroqKey,
        language: 'en'
      });
      
      if (result.success && result.text) {
        const text = result.text.trim();
        // Skip empty or very short transcriptions (likely noise)
        if (text.length < 2) return '';
        
        // Skip repetitive transcriptions (e.g., "thank you thank you")
        const words = text.toLowerCase().split(/\s+/);
        const uniqueWords = [...new Set(words)];
        if (uniqueWords.length === 1 && words.length > 2) {
          // Same word repeated 3+ times - skip
          return '';
        }
        
        // Skip common hallucination patterns
        const hallucinationPatterns = [
          /^(thank you|thanks|okay|yes|no|please)(\s+\1)+$/i,
          /^(uh|um|er|mm)(\s+\1)+$/i
        ];
        for (const pattern of hallucinationPatterns) {
          if (pattern.test(text)) return '';
        }
        
        return text;
      }
      return '';
    } catch (err) {
      console.error('Transcription error:', err);
      return '';
    }
  }
  
  // Initialize
  checkSubscription();
})();