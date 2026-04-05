/**
 * License Manager - Handles trial and subscription validation
 * 
 * TRIAL SYSTEM:
 * - 7-day free trial from first use
 * - After trial: $5.99/month subscription required
 * - License validation via backend API
 */

const LICENSE_CONFIG = {
  trialDays: 7,
  price: 5.99,
  currency: 'USD',
  // Stripe publishable key (safe for frontend)
  stripePublishableKey: 'pk_live_51TBlzWEzYEIyEvTzBGFNHh3gBkjuxRAjJqoOkclYNHWPNoJuJSeSHbbnGu3ulL3Mwrhz9FU3WHDnfAvIPAucdhFa00cLgZKcvn',
  // Backend API URL (deployed)
  licenseApiUrl: 'https://backend-snowy-eight-52.vercel.app/api',
  paymentUrl: 'https://checkout.stripe.com/pay/'
};

// Get trial start date
function getTrialStartDate() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['trialStartDate'], (result) => {
      if (result.trialStartDate) {
        resolve(new Date(result.trialStartDate));
      } else {
        // First time user - start trial now
        const now = new Date();
        chrome.storage.local.set({ trialStartDate: now.toISOString() });
        resolve(now);
      }
    });
  });
}

// Get license info
function getLicenseInfo() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['licenseKey', 'licenseExpiry', 'licenseEmail'], (result) => {
      resolve({
        key: result.licenseKey || null,
        expiry: result.licenseExpiry ? new Date(result.licenseExpiry) : null,
        email: result.licenseEmail || null
      });
    });
  });
}

// Check if user has active license
async function hasActiveLicense() {
  const license = await getLicenseInfo();
  
  if (!license.key || !license.expiry) {
    return false;
  }
  
  // Check if license is still valid
  return new Date() < license.expiry;
}

// Check if trial is active
async function isTrialActive() {
  const trialStart = await getTrialStartDate();
  const trialEnd = new Date(trialStart);
  trialEnd.setDate(trialEnd.getDate() + LICENSE_CONFIG.trialDays);
  
  return new Date() < trialEnd;
}

// Get remaining trial days
async function getTrialDaysRemaining() {
  const trialStart = await getTrialStartDate();
  const trialEnd = new Date(trialStart);
  trialEnd.setDate(trialEnd.getDate() + LICENSE_CONFIG.trialDays);
  
  const now = new Date();
  const remaining = Math.ceil((trialEnd - now) / (1000 * 60 * 60 * 24));
  
  return Math.max(0, remaining);
}

// Get trial end date
async function getTrialEndDate() {
  const trialStart = await getTrialStartDate();
  const trialEnd = new Date(trialStart);
  trialEnd.setDate(trialEnd.getDate() + LICENSE_CONFIG.trialDays);
  return trialEnd;
}

// Validate license key with backend (optional - for paid users)
async function validateLicenseKey(licenseKey, email) {
  try {
    const response = await fetch(LICENSE_CONFIG.licenseApiUrl + '/validate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        licenseKey,
        email,
        productId: 'interview-assistant-pro'
      })
    });
    
    const data = await response.json();
    
    if (data.valid) {
      // Save license info
      await chrome.storage.local.set({
        licenseKey: licenseKey,
        licenseEmail: email,
        licenseExpiry: data.expiresAt
      });
      return { valid: true, expiresAt: data.expiresAt };
    }
    
    return { valid: false, error: data.error || 'Invalid license key' };
  } catch (error) {
    // If backend is unavailable, check local cache
    const license = await getLicenseInfo();
    if (license.key === licenseKey && license.expiry && new Date() < license.expiry) {
      return { valid: true, expiresAt: license.expiry };
    }
    return { valid: false, error: 'Unable to verify license. Please try again.' };
  }
}

// Activate license key
async function activateLicense(licenseKey, email) {
  const result = await validateLicenseKey(licenseKey, email);
  return result;
}

// Clear license (for logout/refund)
function clearLicense() {
  return new Promise((resolve) => {
    chrome.storage.local.remove(['licenseKey', 'licenseExpiry', 'licenseEmail'], resolve);
  });
}

// Get subscription status for UI
async function getSubscriptionStatus() {
  const hasLicense = await hasActiveLicense();
  
  if (hasLicense) {
    const license = await getLicenseInfo();
    return {
      status: 'active',
      type: 'premium',
      expiresAt: license.expiry,
      email: license.email,
      isPremium: true
    };
  }
  
  const trialActive = await isTrialActive();
  
  if (trialActive) {
    const daysRemaining = await getTrialDaysRemaining();
    const trialEnd = await getTrialEndDate();
    return {
      status: 'trial',
      type: 'trial',
      daysRemaining: daysRemaining,
      expiresAt: trialEnd,
      isPremium: true // Trial users get full access
    };
  }
  
  // Trial expired, no license
  return {
    status: 'expired',
    type: 'free',
    isPremium: false,
    price: LICENSE_CONFIG.price,
    paymentUrl: LICENSE_CONFIG.paymentUrl
  };
}

// Export for use in other scripts
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    LICENSE_CONFIG,
    getTrialStartDate,
    getLicenseInfo,
    hasActiveLicense,
    isTrialActive,
    getTrialDaysRemaining,
    getTrialEndDate,
    validateLicenseKey,
    activateLicense,
    clearLicense,
    getSubscriptionStatus
  };
}