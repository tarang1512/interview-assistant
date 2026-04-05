/**
 * Interview Assistant - Popup Script
 */

document.addEventListener('DOMContentLoaded', () => {
  const toggleBtn = document.getElementById('toggleBtn');
  const settingsBtn = document.getElementById('settingsBtn');
  const statusBar = document.getElementById('statusBar');
  const errorMsg = document.getElementById('errorMsg');
  
  // Check API key status
  chrome.storage.local.get(['apiKey', 'provider', 'openrouterKey', 'anthropicKey', 'openaiKey', 'ollamaKey', 'customKey', 'groqApiKey'], (result) => {
    const statusDot = statusBar.querySelector('.status-dot');
    const statusText = statusBar.querySelector('span');
    
    // Check if any AI provider key exists
    const hasAIKey = result.apiKey || result.openrouterKey || result.anthropicKey || result.openaiKey || result.ollamaKey || result.customKey;
    const hasSTTKey = result.groqApiKey;
    
    if (hasAIKey) {
      statusDot.className = 'status-dot ready';
      statusText.textContent = `Ready (${result.provider || 'openrouter'})`;
      toggleBtn.disabled = false;
    } else if (hasSTTKey) {
      // Has STT key but no AI key
      statusDot.className = 'status-dot error';
      statusText.textContent = 'Needs AI key';
      toggleBtn.disabled = true;
      showError('Add an AI provider key (OpenRouter, Anthropic, etc.) in Settings');
    } else {
      statusDot.className = 'status-dot error';
      statusText.textContent = 'Not configured';
      toggleBtn.disabled = true;
      showError('Please configure Settings');
    }
  });
  
  // Toggle overlay
  toggleBtn.addEventListener('click', toggleOverlay);
  
  // Open settings
  settingsBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('popup/settings.html') });
    window.close();
  });
  
  async function toggleOverlay() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      
      if (!tab) {
        showError('No active tab found');
        return;
      }
      
      if (tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) {
        showError('Cannot run on Chrome internal pages');
        return;
      }
      
      // Check for restricted URLs
      if (tab.url.startsWith('file://') || tab.url.includes('chrome.google.com/webstore')) {
        showError('Cannot run on this page. Try a regular website.');
        return;
      }
      
      // Try to send message to content script (it's already injected via manifest)
      try {
        await chrome.tabs.sendMessage(tab.id, { action: 'toggleOverlay' });
        window.close();
      } catch (e) {
        // Content script not loaded - try injecting
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['license.js', 'content.js']
          });
          
          // Wait for script to initialize
          await new Promise(resolve => setTimeout(resolve, 200));
          
          // Try again
          await chrome.tabs.sendMessage(tab.id, { action: 'toggleOverlay' });
          window.close();
        } catch (e2) {
          console.error('Injection error:', e2);
          showError('Could not load on this page. Try refreshing or use a different tab.');
        }
      }
    } catch (error) {
      console.error('Toggle error:', error);
      showError('Error: ' + error.message);
    }
  }
  
  function showError(message) {
    errorMsg.textContent = message;
    errorMsg.style.display = 'block';
  }
});