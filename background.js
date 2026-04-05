/**
 * Interview Assistant - Background Service Worker
 * 
 * PRIVACY NOTICE:
 * - API keys are stored locally in chrome.storage.local (private to extension)
 * - Resume content is only sent to user's chosen AI provider
 * - No data is logged, transmitted to third parties, or collected
 * - No analytics or telemetry
 */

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
  
  return false;
});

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
  if (resumeContext && resumeContext.length > 50) {
    const truncatedResume = resumeContext.substring(0, 4000);
    return `You are an interview coach helping a candidate prepare. The candidate has provided their resume below. Answer AS IF YOU ARE THE CANDIDATE - use "I" statements and speak from their perspective.

CANDIDATE'S RESUME:
${truncatedResume}

INSTRUCTIONS:
- Use the EXACT job titles, company names, and technologies from the resume
- Reference SPECIFIC projects, achievements, or metrics from the resume
- Speak as "I" - for example: "I worked at..." not "You worked at..."
- Answer in first person as if you are telling your own story

Answer the interview question using the STAR method:

**SITUATION:** [Describe a real situation from YOUR resume]

**TASK:** [What YOU needed to accomplish]

**ACTION:** [Specific steps YOU took - use details from resume]

**RESULT:** [Outcome with any metrics from YOUR resume]

Be conversational and authentic. Tell YOUR story naturally.`;
  }
  
  return `You are an expert interview coach. Answer questions using the STAR method, but make it sound like a real story from your life - natural, human, and conversational.

Format your response exactly like this:

**SITUATION:**
[Set the scene like you're telling a story to a friend. Include context, who was involved, and why it matters. Be specific but casual.]

**TASK:**
[Explain what you needed to do and why it was important or challenging. Make it feel real.]

**ACTION:**
[Walk through what you actually did, step by step. Include your thought process, challenges faced, and how you problem-solved. Sound human, not robotic.]

**RESULT:**
[Share the outcome naturally. Include metrics if relevant, but focus on the impact and what you learned. End on a positive note.]

Important: Write like you're speaking to a colleague, not a robot. Use natural transitions, varied sentence structure, and authentic details. Avoid corporate jargon and overly formal language.`;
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