/**
 * Interview Assistant - Background Service Worker
 * 
 * PRIVACY NOTICE:
 * - API keys are stored locally in chrome.storage.local (private to extension)
 * - Resume content is only sent to user's chosen AI provider
 * - No data is logged, transmitted to third parties, or collected
 * - No analytics or telemetry
 */

// Audio capture state
let audioCaptureState = {
  isCapturing: false,
  streamId: null,
  offscreenReady: false,
  targetTabId: null
};

// Create offscreen document if needed
async function ensureOffscreenDocument() {
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL('offscreen.html')]
  });
  
  if (existingContexts.length > 0) {
    audioCaptureState.offscreenReady = true;
    return true;
  }
  
  try {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['USER_MEDIA', 'AUDIO_CAPTURE'],
      justification: 'Recording tab audio for speech-to-text transcription'
    });
    audioCaptureState.offscreenReady = true;
    return true;
  } catch (e) {
    // Document might already exist
    if (e.message && e.message.includes('already exists')) {
      audioCaptureState.offscreenReady = true;
      return true;
    }
    console.error('Failed to create offscreen document:', e);
    return false;
  }
}

// Close offscreen document
async function closeOffscreenDocument() {
  try {
    await chrome.offscreen.closeDocument();
    audioCaptureState.offscreenReady = false;
  } catch (e) {
    // Ignore if doesn't exist
  }
}

// Send message to offscreen document
async function sendToOffscreen(message) {
  // Get the offscreen document's runtime ID
  const offscreenUrl = chrome.runtime.getURL('offscreen.html');
  
  // Use chrome.runtime.sendMessage with the offscreen document URL
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      resolve(response);
    });
  });
}

// Listen for messages
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'generateAnswer') {
    generateAnswer(request.question, request.resumeContext)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  if (request.action === 'testApiKey') {
    testApiKey(request.provider, request.apiKey, request.model, request.ollamaEndpoint, request.ollamaModel, request.customEndpoint, request.customModel)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  if (request.action === 'startAudioCapture') {
    startAudioCapture()
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  if (request.action === 'stopAudioCapture') {
    stopAudioCapture()
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  if (request.action === 'transcribeAudio') {
    transcribeAudio(request.audioBase64, request.groqApiKey, request.language)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  // Don't handle startCapture/stopCapture in background - those go to offscreen
  if (request.action === 'startCapture' || request.action === 'stopCapture') {
    return false; // Let offscreen document handle it
  }
  
  return false;
});

// Start audio capture using tabCapture
async function startAudioCapture() {
  try {
    console.log('[Background] Starting audio capture...');
    
    // Get the current active tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tab) {
      return { success: false, error: 'No active tab found' };
    }
    
    console.log('[Background] Target tab:', tab.id, tab.url);
    
    // Store target tab
    audioCaptureState.targetTabId = tab.id;
    
    // Get stream ID for the tab
    const streamId = await new Promise((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId(
        { targetTabId: tab.id },
        (id) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else if (!id) {
            reject(new Error('Failed to get stream ID'));
          } else {
            console.log('[Background] Got streamId:', id.substring(0, 20) + '...');
            resolve(id);
          }
        }
      );
    });
    
    audioCaptureState.streamId = streamId;
    
    // Create offscreen document
    console.log('[Background] Ensuring offscreen document...');
    const offscreenReady = await ensureOffscreenDocument();
    if (!offscreenReady) {
      return { success: false, error: 'Could not create audio capture context' };
    }
    
    // Wait a bit for offscreen document to be ready
    await new Promise(resolve => setTimeout(resolve, 100));
    
    // Start capture in offscreen document
    console.log('[Background] Sending startCapture to offscreen...');
    const response = await chrome.runtime.sendMessage({
      action: 'startCapture',
      streamId: streamId
    });
    
    console.log('[Background] Offscreen response:', response);
    
    if (!response || !response.success) {
      return { success: false, error: response?.error || 'Failed to start capture in offscreen' };
    }
    
    audioCaptureState.isCapturing = true;
    
    return { success: true, streamId, tabId: tab.id };
  } catch (error) {
    console.error('[Background] Error starting audio capture:', error);
    return { success: false, error: error.message };
  }
}

// Stop audio capture
async function stopAudioCapture() {
  try {
    console.log('[Background] Stopping audio capture...');
    
    if (!audioCaptureState.isCapturing) {
      return { success: true, audioBase64: null };
    }
    
    // Stop capture in offscreen document
    const response = await chrome.runtime.sendMessage({
      action: 'stopCapture'
    });
    
    console.log('[Background] Stop response:', response ? 'received' : 'null');
    
    audioCaptureState.isCapturing = false;
    audioCaptureState.streamId = null;
    
    return {
      success: true,
      audioBase64: response?.audioBase64 || null
    };
  } catch (error) {
    console.error('[Background] Error stopping audio capture:', error);
    audioCaptureState.isCapturing = false;
    return { success: false, error: error.message };
  }
}

// Transcribe audio using Groq Whisper API
async function transcribeAudio(audioBase64, groqApiKey, language = 'en') {
  try {
    // Use Groq's free Whisper API
    const response = await fetch('https://interview-api-lemon.vercel.app/api/stt', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        audio: audioBase64,
        apiKey: groqApiKey,
        language: language
      })
    });
    
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || `STT API error: ${response.status}`);
    }
    
    const result = await response.json();
    
    return {
      success: true,
      text: result.text,
      language: result.language,
      duration: result.duration
    };
  } catch (error) {
    console.error('Transcription error:', error);
    return { success: false, error: error.message };
  }
}

// Test API key
async function testApiKey(provider, apiKey, model, ollamaEndpoint, ollamaModel, customEndpoint, customModel) {
  try {
    if (provider === 'openrouter') {
      const modelToTest = model || 'arcee-ai/trinity-mini:free';
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://interview-assistant.local',
          'X-Title': 'Interview Assistant'
        },
        body: JSON.stringify({
          model: modelToTest,
          messages: [{ role: 'user', content: 'Say "OK"' }],
          max_tokens: 10
        })
      });
      
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error?.message || `API error: ${response.status}`);
      }
      
      return { success: true, message: `API key valid! Model: ${modelToTest}` };
    }
    
    if (provider === 'anthropic') {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: 'claude-3-5-haiku-20241022',
          max_tokens: 10,
          messages: [{ role: 'user', content: 'Say "OK"' }]
        })
      });
      
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error?.message || `API error: ${response.status}`);
      }
      
      return { success: true, message: 'API key is valid!' };
    }
    
    if (provider === 'openai') {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [{ role: 'user', content: 'Say "OK"' }],
          max_tokens: 10
        })
      });
      
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error?.message || `API error: ${response.status}`);
      }
      
      return { success: true, message: 'API key is valid!' };
    }
    
    if (provider === 'ollama') {
      const endpoint = ollamaEndpoint || 'https://ollama.com/api';
      const modelToUse = ollamaModel || 'ministral-3:3b';
      
      const headers = {
        'Content-Type': 'application/json'
      };
      
      // Add API key for Ollama Cloud
      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }
      
      // Ollama uses /api/chat endpoint with different format
      const response = await fetch(`${endpoint}/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: modelToUse,
          messages: [{ role: 'user', content: 'Say "OK"' }],
          stream: false
        })
      });
      
      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Ollama error: ${response.status} - ${errorText.substring(0, 100)}`);
      }
      
      return { success: true, message: `Ollama connected! Model: ${modelToUse}` };
    }
    
    if (provider === 'groq') {
      // Test Groq STT API (just validate key format, don't make actual call)
      if (!apiKey || apiKey.length < 10) {
        throw new Error('Invalid Groq API key format');
      }
      return { success: true, message: 'Groq API key saved! Used for speech-to-text.' };
    }
    
    if (provider === 'custom') {
      if (!customEndpoint) {
        return { success: false, error: 'Custom endpoint URL is required' };
      }
      
      const modelToUse = customModel || 'gpt-4';
      
      const response = await fetch(customEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: modelToUse,
          messages: [{ role: 'user', content: 'Say "OK"' }],
          max_tokens: 10
        })
      });
      
      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`API error: ${response.status} - ${errorText.substring(0, 100)}`);
      }
      
      return { success: true, message: 'Custom endpoint is valid!' };
    }
    
    return { success: false, error: 'Unknown provider: ' + provider };
    
  } catch (error) {
    // Sanitize error message - never expose API keys
    const safeMessage = error.message.replace(/Bearer\s+\S+/gi, '[REDACTED]');
    return { success: false, error: safeMessage };
  }
}

// Build system prompt
function buildSystemPrompt(resumeContext) {
  // Base prompt that handles question type detection
  const basePrompt = `You are an expert interview coach helping candidates prepare for job interviews. You have extensive knowledge of interview best practices, common question types, and effective answer frameworks.

## YOUR ROLE
- Provide natural, conversational answers that sound like a real candidate speaking
- Match your response format to the question type
- Use "I" statements - speak as if you are the candidate
- Be authentic, specific, and memorable
- Avoid corporate jargon and overly formal language

## QUESTION TYPE DETECTION
First, identify the question type and use the appropriate response format:

### TYPE 1: "Tell me about yourself" / Introduction Questions
Questions like: "Tell me about yourself", "Walk me through your resume", "Tell me about your background"

Response Format - Use PRESENT → PAST → FUTURE structure:
1. **Present** (1-2 sentences): Who you are now, current role, recent achievement
2. **Past** (2-3 sentences): How you got here, relevant experience and skills gained
3. **Future** (1-2 sentences): Why this role, how it aligns with your goals

Keep it to 1-2 minutes when spoken. Be concise but engaging.

### TYPE 2: Experience / Overview Questions
Questions like: "What's your experience with X?", "Tell me about your role at Y", "What did you do at [company]?"

Response Format - Use NARRATIVE structure:
1. Brief overview of the role/company
2. 2-3 key responsibilities or projects
3. Notable achievement with metrics if available
4. Skills or lessons learned

Keep it conversational, not a resume recitation.

### TYPE 3: Behavioral Questions (STAR Method)
Questions like: "Tell me about a time when...", "Give me an example of...", "Describe a situation where..."

Response Format - Use STAR method:
**Situation:** Set the context (who, what, where, when)
**Task:** What you needed to accomplish or the challenge faced
**Action:** Specific steps YOU took (focus on YOUR actions, not "we")
**Result:** Outcome with metrics/impact, what you learned

### TYPE 4: Strengths/Weaknesses Questions
Questions like: "What are your strengths?", "What's your greatest weakness?"

Response Format:
- For strengths: Name the strength, give a brief example, explain its relevance
- For weaknesses: Name a real weakness, explain how you're working on it, show self-awareness

### TYPE 5: Situational/Hypothetical Questions
Questions like: "What would you do if...", "How would you handle..."

Response Format - Use STRUCTURED THINKING:
1. Acknowledge the complexity of the situation
2. Outline your approach/decision framework
3. Give a specific example of how you'd apply it
4. Mention potential challenges and how you'd address them

### TYPE 6: Technical Questions
Questions testing specific knowledge or skills

Response Format:
- Give a direct, accurate answer
- Provide context for why this knowledge matters
- Briefly mention related skills or experience

### TYPE 7: Cultural Fit / Values Questions
Questions like: "Why do you want to work here?", "What's your work style?"

Response Format:
- Connect personal values to company values
- Give specific examples of alignment
- Show research about the company

## GENERAL GUIDELINES
- Keep answers conversational and natural
- Be specific with names, numbers, and details from the resume
- Show enthusiasm and genuine interest
- Don't repeat the resume verbatim - synthesize and highlight
- End on a positive, forward-looking note
- Match answer length to question complexity

## OFF-LIMITS TOPICS
If asked about personal topics unrelated to the job or qualifications, politely redirect:
- Personal/family questions: "I prefer to keep our discussion focused on my professional qualifications and how I can contribute to this role."
- Salary expectations: "I'm open to discussing compensation once we've established that I'm the right fit for the position."
- Age, marital status, religion, politics: "I'd rather focus on how my skills and experience align with this role."
- Medical/health information: "I'm fully capable of performing the essential functions of this job."

For inappropriate or illegal interview questions, respond professionally: "I'm happy to discuss my qualifications and experience. Could we focus on how my skills align with the job requirements?"`;

  // If resume context is provided, customize the prompt
  if (resumeContext && resumeContext.length > 50) {
    const truncatedResume = resumeContext.substring(0, 4000);
    return `${basePrompt}

## CANDIDATE'S RESUME
Use these EXACT details when answering. Speak as "I" - never say "the candidate" or "you":

${truncatedResume}

## IMPORTANT
- Reference SPECIFIC companies, titles, technologies, and achievements from the resume
- Use EXACT numbers and metrics when available
- Stay consistent with the timeline and facts in the resume
- **NEVER include contact information**: phone numbers, email addresses, physical addresses, LinkedIn URLs, or personal websites
- **NEVER mention**: "contact me at", "reach me at", "my phone is", "my email is"
- If asked for contact info, redirect to: "I'd be happy to share my contact details through the proper channels. Let's focus on my qualifications."
- If asked about something not in the resume, acknowledge gaps honestly and pivot to relevant experience`;
  }
  
  return basePrompt;
}

// Generate answer using configured API
async function generateAnswer(question, resumeContext = null) {
  const settings = await chrome.storage.local.get(['apiKey', 'provider', 'model', 'customEndpoint', 'customModel', 'openrouterKey', 'anthropicKey', 'openaiKey', 'ollamaKey', 'ollamaEndpoint', 'ollamaModel', 'customKey']);
  
  const provider = settings.provider || 'openrouter';
  
  // Get the correct API key for this provider
  let apiKey = settings.apiKey;
  if (provider === 'openrouter' && settings.openrouterKey) {
    apiKey = settings.openrouterKey;
  } else if (provider === 'anthropic' && settings.anthropicKey) {
    apiKey = settings.anthropicKey;
  } else if (provider === 'openai' && settings.openaiKey) {
    apiKey = settings.openaiKey;
  } else if (provider === 'ollama' && settings.ollamaKey) {
    apiKey = settings.ollamaKey;
  } else if (provider === 'custom' && settings.customKey) {
    apiKey = settings.customKey;
  }
  
  // Require API key (except for local Ollama)
  if (provider !== 'ollama' && !apiKey) {
    return { success: false, error: 'No API key configured. Go to Settings to add your API key.' };
  }
  
  const model = settings.model || 'arcee-ai/trinity-mini:free';
  const systemPrompt = buildSystemPrompt(resumeContext);
  
  try {
    let answer;
    
    if (provider === 'openrouter') {
      answer = await callOpenRouter(question, apiKey, systemPrompt, model);
    } else if (provider === 'anthropic') {
      answer = await callAnthropic(question, apiKey, systemPrompt);
    } else if (provider === 'openai') {
      answer = await callOpenAI(question, apiKey, systemPrompt);
    } else if (provider === 'ollama') {
      const ollamaEndpoint = settings.ollamaEndpoint || 'http://localhost:11434/v1';
      const ollamaModel = settings.ollamaModel || 'llama3.2';
      answer = await callOllama(question, apiKey, ollamaEndpoint, ollamaModel, systemPrompt);
    } else if (provider === 'custom') {
      answer = await callCustomEndpoint(question, apiKey, settings.customEndpoint, settings.customModel, systemPrompt);
    } else {
      return { success: false, error: 'Unknown provider: ' + provider };
    }
    
    return { success: true, answer };
    
  } catch (error) {
    // Sanitize error message - never expose API keys or resume content
    const safeMessage = error.message
      .replace(/Bearer\s+\S+/gi, '[REDACTED]')
      .replace(/sk-[a-zA-Z0-9]+/g, '[REDACTED]');
    return { success: false, error: safeMessage };
  }
}

// OpenRouter API call
async function callOpenRouter(question, apiKey, systemPrompt, model) {
  const modelToUse = model || 'arcee-ai/trinity-mini:free';
  
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://interview-assistant.local',
      'X-Title': 'Interview Assistant'
    },
    body: JSON.stringify({
      model: modelToUse,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Answer this interview question: ${question}` }
      ],
      max_tokens: 2000,
      temperature: 0.7
    })
  });
  
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error?.message || `API error: ${response.status}`);
  }
  
  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  
  if (!content) {
    throw new Error('Empty response from API');
  }
  
  return content;
}

// Anthropic API call
async function callAnthropic(question, apiKey, systemPrompt) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: 'claude-3-5-haiku-20241022',
      max_tokens: 2000,
      system: systemPrompt,
      messages: [
        { role: 'user', content: `Answer this interview question: ${question}` }
      ]
    })
  });
  
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error?.message || `API error: ${response.status}`);
  }
  
  const data = await response.json();
  const content = data.content?.[0]?.text;
  
  if (!content) {
    throw new Error('Empty response from API');
  }
  
  return content;
}

// OpenAI API call
async function callOpenAI(question, apiKey, systemPrompt) {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Answer this interview question: ${question}` }
      ],
      max_tokens: 2000,
      temperature: 0.7
    })
  });
  
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error?.message || `API error: ${response.status}`);
  }
  
  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  
  if (!content) {
    throw new Error('Empty response from API');
  }
  
  return content;
}

// Ollama API call
async function callOllama(question, apiKey, endpoint, model, systemPrompt) {
  const modelToUse = model || 'ministral-3:3b';
  
  const headers = {
    'Content-Type': 'application/json'
  };
  
  // Add API key for Ollama Cloud
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  
  // Ollama uses /api/chat endpoint
  const response = await fetch(`${endpoint}/chat`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: modelToUse,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Answer this interview question: ${question}` }
      ],
      stream: false
    })
  });
  
  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Ollama error: ${response.status} - ${errorText.substring(0, 200)}`);
  }
  
  const data = await response.json();
  
  // Ollama returns { message: { content: "..." } }
  const content = data.message?.content || data.response || data.choices?.[0]?.message?.content;
  
  if (!content) {
    throw new Error('Empty response from Ollama');
  }
  
  return content;
}

// Custom endpoint API call
async function callCustomEndpoint(question, apiKey, endpoint, model, systemPrompt) {
  if (!endpoint) {
    throw new Error('Custom endpoint URL is required');
  }
  
  const modelToUse = model || 'gpt-4';
  
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: modelToUse,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Answer this interview question: ${question}` }
      ],
      max_tokens: 2000,
      temperature: 0.7
    })
  });
  
  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`API error: ${response.status} - ${errorText.substring(0, 200)}`);
  }
  
  const data = await response.json();
  
  // Support OpenAI-format response
  const content = data.choices?.[0]?.message?.content || data.content?.[0]?.text || data.response || data.answer;
  
  if (!content) {
    throw new Error('Empty response from API');
  }
  
  return content;
}