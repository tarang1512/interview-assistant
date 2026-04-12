/**
 * Interview Assistant - Settings Script
 */

document.addEventListener('DOMContentLoaded', () => {
  const providerSelect = document.getElementById('provider');
  const apiKeyInput = document.getElementById('apiKey');
  const keyNote = document.getElementById('keyNote');
  const modelSelectGroup = document.getElementById('modelSelectGroup');
  const modelSelect = document.getElementById('model');
  const ollamaConfigSection = document.getElementById('ollamaConfigSection');
  const ollamaEndpointSelect = document.getElementById('ollamaEndpoint');
  const ollamaCustomEndpoint = document.getElementById('ollamaCustomEndpoint');
  const ollamaModelSelect = document.getElementById('ollamaModelSelect');
  const ollamaModelInput = document.getElementById('ollamaModel');
  const customEndpointSection = document.getElementById('customEndpointSection');
  const customEndpointInput = document.getElementById('customEndpoint');
  const customModelInput = document.getElementById('customModel');
  const testBtn = document.getElementById('testBtn');
  const saveBtn = document.getElementById('saveBtn');
  const statusDiv = document.getElementById('status');
  const termsCheckbox = document.getElementById('termsCheckbox');
  
  // Groq API Key for STT
  const groqApiKeyInput = document.getElementById('groqApiKey');
  const testGroqBtn = document.getElementById('testGroqBtn');
  const saveGroqBtn = document.getElementById('saveGroqBtn');
  const groqStatusDiv = document.getElementById('groqStatus');

  // Privacy Policy Modal
  const privacyModal = document.getElementById('privacyModal');
  const privacyLink = document.getElementById('privacyLink');
  const closePrivacy = document.getElementById('closePrivacy');
  
  privacyLink.addEventListener('click', (e) => {
    e.preventDefault();
    privacyModal.style.display = 'block';
  });
  
  closePrivacy.addEventListener('click', () => {
    privacyModal.style.display = 'none';
  });
  
  window.addEventListener('click', (e) => {
    if (e.target === privacyModal) {
      privacyModal.style.display = 'none';
    }
  });
  
  // Terms checkbox validation
  function validateTerms() {
    const isChecked = termsCheckbox.checked;
    saveBtn.disabled = !isChecked;
    if (!isChecked) {
      saveBtn.title = 'Please agree to the Terms of Service to save settings';
    } else {
      saveBtn.title = '';
    }
  }
  
  termsCheckbox.addEventListener('change', validateTerms);

  // Check if terms were already accepted
  chrome.storage.local.get(['termsAccepted', 'groqApiKey'], (result) => {
    if (result.termsAccepted) {
      termsCheckbox.checked = true;
      validateTerms();
    }
    // Load Groq API key for STT
    if (result.groqApiKey) {
      groqApiKeyInput.value = result.groqApiKey;
    }
  });

  // Default models for each provider
  const defaultModels = {
    openrouter: 'google/gemma-4-26b-a4b-it:free',
    anthropic: 'claude-3-5-haiku-20241022',
    openai: 'gpt-4o-mini',
    ollama: 'ministral-3:3b',
    custom: ''
  };

  // Default endpoints for Ollama
  const ollamaEndpoints = {
    cloud: 'https://ollama.com/api',
    local: 'http://localhost:11434/api'
  };

  // Show/hide custom endpoint input
  ollamaEndpointSelect.addEventListener('change', () => {
    if (ollamaEndpointSelect.value === 'custom') {
      ollamaCustomEndpoint.style.display = 'block';
    } else {
      ollamaCustomEndpoint.style.display = 'none';
    }
  });

  // Sync model select with model input
  ollamaModelSelect.addEventListener('change', () => {
    if (ollamaModelSelect.value) {
      ollamaModelInput.value = ollamaModelSelect.value;
    }
  });

  // Update note and show/hide fields based on provider
  function updateProviderUI() {
    const provider = providerSelect.value;

    // Store current model for this provider before switching
    const currentModel = modelSelect.value;
    const currentProvider = providerSelect.dataset.previousProvider || 'openrouter';

    // Save the model for the previous provider
    if (currentModel && currentProvider === 'openrouter') {
      localStorage.setItem(`model_${currentProvider}`, currentModel);
    }

    // Update provider-specific UI
    if (provider === 'openrouter') {
      keyNote.innerHTML = 'Get a free OpenRouter key at <a href="https://openrouter.ai/keys" target="_blank">openrouter.ai/keys</a><br><span style="color:#fbbf24">⚠️ Requires privacy settings: <a href="https://openrouter.ai/settings/privacy" target="_blank">enable here</a></span>';
      modelSelectGroup.classList.add('visible');
      ollamaConfigSection.classList.remove('visible');
      customEndpointSection.classList.remove('visible');
      apiKeyInput.placeholder = 'Enter your API key...';
      apiKeyInput.disabled = false;
    } else if (provider === 'anthropic') {
      keyNote.innerHTML = 'Get an Anthropic API key at <a href="https://console.anthropic.com" target="_blank">console.anthropic.com</a>';
      modelSelectGroup.classList.remove('visible');
      ollamaConfigSection.classList.remove('visible');
      customEndpointSection.classList.remove('visible');
      apiKeyInput.placeholder = 'Enter your Anthropic API key...';
      apiKeyInput.disabled = false;
    } else if (provider === 'openai') {
      keyNote.innerHTML = 'Get an OpenAI API key at <a href="https://platform.openai.com/api-keys" target="_blank">platform.openai.com/api-keys</a>';
      modelSelectGroup.classList.remove('visible');
      ollamaConfigSection.classList.remove('visible');
      customEndpointSection.classList.remove('visible');
      apiKeyInput.placeholder = 'Enter your OpenAI API key...';
      apiKeyInput.disabled = false;
    } else if (provider === 'ollama') {
      keyNote.innerHTML = 'Local Ollama: No API key needed.<br>Ollama Cloud: Enter your API key from <a href="https://ollama.cloud" target="_blank">ollama.cloud</a>';
      modelSelectGroup.classList.remove('visible');
      ollamaConfigSection.classList.add('visible');
      customEndpointSection.classList.remove('visible');
      apiKeyInput.placeholder = 'API key (optional for local)';
      apiKeyInput.disabled = false;
    } else if (provider === 'custom') {
      keyNote.innerHTML = 'Enter your API key and custom endpoint URL';
      modelSelectGroup.classList.remove('visible');
      ollamaConfigSection.classList.remove('visible');
      customEndpointSection.classList.add('visible');
      apiKeyInput.placeholder = 'Enter your API key...';
      apiKeyInput.disabled = false;
    }

    // Restore model for this provider (or use default)
    if (provider === 'openrouter') {
      const savedModel = localStorage.getItem(`model_${provider}`);
      if (savedModel) {
        modelSelect.value = savedModel;
      }
    }

    // Store current provider
    providerSelect.dataset.previousProvider = provider;
  }

  // Load settings
  chrome.storage.local.get(['provider', 'apiKey', 'model', 'customEndpoint', 'customModel', 'openrouterKey', 'anthropicKey', 'openaiKey', 'ollamaKey', 'ollamaEndpoint', 'ollamaModel', 'customKey'], (result) => {
    const provider = result.provider || 'openrouter';
    providerSelect.value = provider;
    providerSelect.dataset.previousProvider = provider;

    // Load the correct API key for this provider
    if (provider === 'openrouter') {
      apiKeyInput.value = result.openrouterKey || result.apiKey || '';
    } else if (provider === 'anthropic') {
      apiKeyInput.value = result.anthropicKey || result.apiKey || '';
    } else if (provider === 'openai') {
      apiKeyInput.value = result.openaiKey || result.apiKey || '';
    } else if (provider === 'ollama') {
      apiKeyInput.value = result.ollamaKey || '';
      if (result.ollamaEndpoint) {
        if (result.ollamaEndpoint === ollamaEndpoints.cloud) {
          ollamaEndpointSelect.value = 'https://ollama.com/api';
        } else if (result.ollamaEndpoint === ollamaEndpoints.local) {
          ollamaEndpointSelect.value = 'http://localhost:11434/api';
        } else {
          ollamaEndpointSelect.value = 'custom';
          ollamaCustomEndpoint.value = result.ollamaEndpoint;
          ollamaCustomEndpoint.style.display = 'block';
        }
      }
      if (result.ollamaModel) {
        ollamaModelInput.value = result.ollamaModel;
      }
    } else if (provider === 'custom') {
      apiKeyInput.value = result.customKey || result.apiKey || '';
    } else {
      apiKeyInput.value = result.apiKey || '';
    }

    // Load model for current provider
    if (provider === 'openrouter') {
      let savedModel = localStorage.getItem('model_openrouter') || result.model || defaultModels.openrouter;
      // Validate saved model - if invalid (like broken arcee-ai/trinity-mini:free), clear it
      if (savedModel && savedModel.includes('trinity-mini:free')) {
        savedModel = defaultModels.openrouter;
        localStorage.setItem('model_openrouter', savedModel);
      }
      modelSelect.value = savedModel;
    }

    if (result.customEndpoint) {
      customEndpointInput.value = result.customEndpoint;
    }
    if (result.customModel) {
      customModelInput.value = result.customModel;
    }

    updateProviderUI();
  });

  // Provider change - load saved key for new provider
  providerSelect.addEventListener('change', async () => {
    const newProvider = providerSelect.value;

    // Load saved keys for the new provider
    const result = await chrome.storage.local.get(['apiKey', 'openrouterKey', 'anthropicKey', 'openaiKey', 'ollamaKey', 'customKey']);

    if (newProvider === 'openrouter') {
      apiKeyInput.value = result.openrouterKey || result.apiKey || '';
    } else if (newProvider === 'anthropic') {
      apiKeyInput.value = result.anthropicKey || result.apiKey || '';
    } else if (newProvider === 'openai') {
      apiKeyInput.value = result.openaiKey || result.apiKey || '';
    } else if (newProvider === 'ollama') {
      apiKeyInput.value = result.ollamaKey || '';
    } else if (newProvider === 'custom') {
      apiKeyInput.value = result.customKey || result.apiKey || '';
    } else {
      apiKeyInput.value = result.apiKey || '';
    }

    statusDiv.style.display = 'none';
    updateProviderUI();
  });

  // Test API key
  testBtn.addEventListener('click', async () => {
    const provider = providerSelect.value;
    const apiKey = apiKeyInput.value.trim();
    const model = modelSelect.value;
    const ollamaEndpoint = ollamaEndpointSelect.value === 'custom' ? ollamaCustomEndpoint.value.trim() : ollamaEndpointSelect.value;
    const ollamaModel = ollamaModelInput.value.trim() || 'llama3.2';
    const customEndpoint = customEndpointInput.value.trim();
    const customModel = customModelInput.value.trim();

    // Validate required fields
    if (provider !== 'ollama' && !apiKey) {
      showStatus('Please enter an API key', 'error');
      return;
    }

    if (provider === 'ollama' && ollamaEndpointSelect.value === 'custom' && !ollamaCustomEndpoint.value.trim()) {
      showStatus('Please enter a custom Ollama endpoint', 'error');
      return;
    }

    if (provider === 'custom' && !customEndpoint) {
      showStatus('Please enter a custom endpoint URL', 'error');
      return;
    }

    testBtn.disabled = true;
    testBtn.textContent = 'Testing...';
    statusDiv.style.display = 'none';

    try {
      const response = await chrome.runtime.sendMessage({
        action: 'testApiKey',
        provider,
        apiKey,
        model,
        ollamaEndpoint,
        ollamaModel,
        customEndpoint,
        customModel
      });

      if (response.success) {
        showStatus('✓ ' + response.message, 'success');
      } else {
        showStatus('✗ ' + response.error, 'error');
      }
    } catch (e) {
      showStatus('✗ Error: ' + e.message, 'error');
    }

    testBtn.disabled = false;
    testBtn.textContent = 'Test API Key';
  });

  // Save settings
  saveBtn.addEventListener('click', () => {
    const provider = providerSelect.value;
    const apiKey = apiKeyInput.value.trim();
    const model = modelSelect.value;
    const ollamaEndpoint = ollamaEndpointSelect.value === 'custom' ? ollamaCustomEndpoint.value.trim() : ollamaEndpointSelect.value;
    const ollamaModel = ollamaModelInput.value.trim() || 'llama3.2';
    const customEndpoint = customEndpointInput.value.trim();
    const customModel = customModelInput.value.trim();

    // Validate
    if (provider !== 'ollama' && !apiKey) {
      showStatus('Please enter an API key', 'error');
      return;
    }

    if (provider === 'ollama' && ollamaEndpointSelect.value === 'custom' && !ollamaCustomEndpoint.value.trim()) {
      showStatus('Please enter a custom Ollama endpoint', 'error');
      return;
    }

    if (provider === 'custom' && !customEndpoint) {
      showStatus('Please enter a custom endpoint URL', 'error');
      return;
    }

    // Save provider-specific settings
    const saveData = {
      provider,
      apiKey,
      model,
      ollamaEndpoint,
      ollamaModel,
      customEndpoint,
      customModel
    };

    // Save provider-specific keys
    if (provider === 'openrouter') {
      saveData.openrouterKey = apiKey;
      localStorage.setItem('model_openrouter', model);
    } else if (provider === 'anthropic') {
      saveData.anthropicKey = apiKey;
    } else if (provider === 'openai') {
      saveData.openaiKey = apiKey;
    } else if (provider === 'ollama') {
      saveData.ollamaKey = apiKey;
    } else if (provider === 'custom') {
      saveData.customKey = apiKey;
    }

    // Save terms acceptance
    saveData.termsAccepted = true;
    saveData.termsAcceptedAt = new Date().toISOString();

    chrome.storage.local.set(saveData, () => {
      showStatus('✓ Settings saved!', 'success');
    });
  });

  function showStatus(message, type) {
    statusDiv.textContent = message;
    statusDiv.className = 'status ' + type;
    statusDiv.style.display = 'block';
  }
  
  // Test Groq API Key for STT
  testGroqBtn.addEventListener('click', async () => {
    const groqApiKey = groqApiKeyInput.value.trim();
    
    if (!groqApiKey) {
      showGroqStatus('Please enter a Groq API key', 'error');
      return;
    }
    
    testGroqBtn.disabled = true;
    testGroqBtn.textContent = 'Testing...';
    showGroqStatus('', '');
    
    try {
      // Just validate the key format - Groq keys start with 'gsk_'
      if (!groqApiKey.startsWith('gsk_')) {
        showGroqStatus('Invalid key format. Groq keys start with gsk_', 'error');
        testGroqBtn.disabled = false;
        testGroqBtn.textContent = 'Test Groq Key';
        return;
      }
      
      showGroqStatus('✓ API key format looks valid!', 'success');
    } catch (e) {
      showGroqStatus('✗ Error: ' + e.message, 'error');
    }
    
    testGroqBtn.disabled = false;
    testGroqBtn.textContent = 'Test Groq Key';
  });
  
  // Save Groq API Key
  saveGroqBtn.addEventListener('click', () => {
    const groqApiKey = groqApiKeyInput.value.trim();
    
    if (!groqApiKey) {
      showGroqStatus('Please enter a Groq API key', 'error');
      return;
    }
    
    chrome.storage.local.set({ groqApiKey }, () => {
      showGroqStatus('✓ Groq API key saved! Speech-to-text is ready.', 'success');
    });
  });
  
  function showGroqStatus(message, type) {
    groqStatusDiv.textContent = message;
    groqStatusDiv.className = 'status ' + type;
    groqStatusDiv.style.display = 'block';
  }
});