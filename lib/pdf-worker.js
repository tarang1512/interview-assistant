// PDF.js worker for content script
// This file is imported as a blob URL to process PDFs

self.onmessage = async function(e) {
  const { arrayBuffer, pdfJsUrl, workerUrl } = e.data;
  
  try {
    // Import PDF.js
    importScripts(pdfJsUrl);
    
    // Set worker
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
    
    // Load PDF
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    let fullText = '';
    
    // Extract text from all pages
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      
      // Group items by Y position for proper line structure
      const lines = {};
      textContent.items.forEach(item => {
        const y = Math.round(item.transform[5]);
        if (!lines[y]) lines[y] = [];
        lines[y].push(item);
      });
      
      // Sort lines top to bottom
      const sortedYs = Object.keys(lines).sort((a, b) => b - a);
      
      // Sort items in each line left to right
      sortedYs.forEach(y => {
        lines[y].sort((a, b) => a.transform[4] - b.transform[4]);
        const lineText = lines[y].map(item => item.str).join(' ');
        if (lineText.trim()) {
          fullText += lineText + '\n';
        }
      });
      
      fullText += '\n';
    }
    
    self.postMessage({ success: true, text: fullText.trim() });
  } catch (error) {
    self.postMessage({ success: false, error: error.message });
  }
};