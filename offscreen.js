/**
 * Offscreen document for audio capture
 * This handles MediaRecorder in a DOM-enabled context
 */

let mediaRecorder = null;
let audioChunks = [];
let currentStream = null;

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'startCapture') {
    startCapture(request.streamId)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  if (request.action === 'stopCapture') {
    stopCapture()
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  return false;
});

async function startCapture(streamId) {
  try {
    // Use the streamId to get tab audio via getUserMedia with chromeMediaSource
    const constraints = {
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId
        }
      },
      video: false
    };
    
    currentStream = await navigator.mediaDevices.getUserMedia(constraints);
    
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
      currentStream.getTracks().forEach(t => t.stop());
      return { success: false, error: 'No supported audio codec' };
    }
    
    audioChunks = [];
    
    mediaRecorder = new MediaRecorder(currentStream, {
      mimeType: selectedMime
    });
    
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        audioChunks.push(event.data);
      }
    };
    
    mediaRecorder.start(1000); // Collect data every second
    
    return { success: true };
    
  } catch (error) {
    console.error('Offscreen capture error:', error);
    return { success: false, error: error.message };
  }
}

async function stopCapture() {
  return new Promise((resolve) => {
    if (!mediaRecorder || mediaRecorder.state === 'inactive') {
      // No recording active, return empty
      if (currentStream) {
        currentStream.getTracks().forEach(t => t.stop());
      }
      resolve({ success: true, audioBase64: null });
      return;
    }
    
    mediaRecorder.onstop = async () => {
      if (audioChunks.length === 0) {
        if (currentStream) {
          currentStream.getTracks().forEach(t => t.stop());
        }
        resolve({ success: true, audioBase64: null });
        return;
      }
      
      const audioBlob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
      
      // Convert to base64
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = reader.result.split(',')[1];
        
        // Cleanup
        audioChunks = [];
        if (currentStream) {
          currentStream.getTracks().forEach(t => t.stop());
          currentStream = null;
        }
        mediaRecorder = null;
        
        resolve({ success: true, audioBase64: base64 });
      };
      reader.onerror = () => {
        resolve({ success: false, error: 'Failed to read audio' });
      };
      reader.readAsDataURL(audioBlob);
    };
    
    mediaRecorder.stop();
  });
}