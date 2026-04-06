/**
 * Offscreen document for audio capture
 * This handles MediaRecorder in a DOM-enabled context
 */

let mediaRecorder = null;
let audioChunks = [];
let currentStream = null;

console.log('[Offscreen] Document loaded');

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('[Offscreen] Received message:', request.action);
  
  if (request.action === 'startCapture') {
    startCapture(request.streamId)
      .then(result => {
        console.log('[Offscreen] startCapture result:', result);
        sendResponse(result);
      })
      .catch(error => {
        console.error('[Offscreen] startCapture error:', error);
        sendResponse({ success: false, error: error.message });
      });
    return true; // Keep channel open for async response
  }
  
  if (request.action === 'stopCapture') {
    stopCapture()
      .then(result => {
        console.log('[Offscreen] stopCapture result:', result ? 'has audio' : 'no audio');
        sendResponse(result);
      })
      .catch(error => {
        console.error('[Offscreen] stopCapture error:', error);
        sendResponse({ success: false, error: error.message });
      });
    return true; // Keep channel open for async response
  }
  
  return false;
});

async function startCapture(streamId) {
  try {
    console.log('[Offscreen] Starting capture with streamId:', streamId?.substring(0, 20) + '...');
    
    // Use the streamId to get tab audio via getUserMedia with chromeMediaSource
    // For tabCapture, we need to use navigator.mediaDevices.getUserMedia with
    // constraints that specify chromeMediaSource: 'tab'
    const constraints = {
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId
        }
      },
      video: false
    };
    
    console.log('[Offscreen] Requesting getUserMedia...');
    currentStream = await navigator.mediaDevices.getUserMedia(constraints);
    console.log('[Offscreen] Got stream, audio tracks:', currentStream.getAudioTracks().length);
    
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
        console.log('[Offscreen] Using MIME type:', selectedMime);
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
    
    mediaRecorder.onerror = (event) => {
      console.error('[Offscreen] MediaRecorder error:', event);
    };
    
    mediaRecorder.start(1000);
    console.log('[Offscreen] MediaRecorder started, state:', mediaRecorder.state);
    
    return { success: true };
    
  } catch (error) {
    console.error('[Offscreen] startCapture error:', error);
    return { success: false, error: error.message };
  }
}

async function stopCapture() {
  return new Promise((resolve) => {
    if (!mediaRecorder || mediaRecorder.state === 'inactive') {
      // No recording active
      if (currentStream) {
        currentStream.getTracks().forEach(t => t.stop());
      }
      resolve({ success: true, audioBase64: null });
      return;
    }
    
    mediaRecorder.onstop = async () => {
      console.log('[Offscreen] MediaRecorder stopped, chunks:', audioChunks.length);
      
      if (audioChunks.length === 0) {
        if (currentStream) {
          currentStream.getTracks().forEach(t => t.stop());
        }
        resolve({ success: true, audioBase64: null });
        return;
      }
      
      const mimeType = mediaRecorder.mimeType || 'audio/webm';
      const audioBlob = new Blob(audioChunks, { type: mimeType });
      console.log('[Offscreen] Audio blob size:', audioBlob.size);
      
      // Convert to base64
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = reader.result.split(',')[1];
        console.log('[Offscreen] Base64 length:', base64?.length);
        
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
        console.error('[Offscreen] FileReader error');
        resolve({ success: false, error: 'Failed to read audio' });
      };
      reader.readAsDataURL(audioBlob);
    };
    
    mediaRecorder.stop();
  });
}