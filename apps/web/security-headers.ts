/**
 * Sent with every page. The development server uses them already; whatever
 * serves the built files in production must send the same ones.
 */
export const securityHeaders = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    // Vuetify writes its theme colours into a <style> tag.
    "style-src 'self' 'unsafe-inline'",
    // The map: its tiles and fonts come from OpenFreeMap, and the library draws in a worker of its own.
    "img-src 'self' data: blob:",
    "connect-src 'self' https://tiles.openfreemap.org",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};
