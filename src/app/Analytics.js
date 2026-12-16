import ReactGA from 'react-ga4';

// Analytics is off unless a measurement ID is set at build time,
// e.g. REACT_APP_GA_ID=G-XXXXXXX yarn build
const GA_ID = process.env.REACT_APP_GA_ID;
let initialized = false;

/**
 * Initializes GA4 and sets persistent parameters correctly for version 2.1.0
 */
export function initializeAnalytics(segment, darkMode, openingBookType) {
  if (!GA_ID) {
    return;
  }
  ReactGA.initialize(GA_ID, {
    // gtagOptions sends these parameters directly to the 'config' command
    // this ensures they are attached to the very first pageview hit.
    gtagOptions: {
      user_segment: segment,
      dark_mode: darkMode,
      opening_book: openingBookType
    }
  });
  initialized = true;

  // This ensures any hits sent AFTER initialization also carry these values
  ReactGA.set({
    user_segment: segment,
    dark_mode: darkMode,
    opening_book: openingBookType
  });
}

/**
 * Tracks a pageview.
 */
export function trackPageView() {
  if (!initialized) {
    return;
  }
  ReactGA.send({
    hitType: 'pageview',
    page: window.location.pathname + window.location.search
  });
}

/**
 * Tracks custom events.
 * Note: react-ga4 maps 'category' to 'event_category' automatically.
 */
export function trackEvent(category, action, label, value, nonInteraction) {
  if (!initialized) {
    return;
  }
  ReactGA.event({
    category: category,
    action: action,
    label: label,
    value: value,
    nonInteraction: nonInteraction
  });
}
