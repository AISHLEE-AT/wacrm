export const BRAND = {
  appName: 'AISOLOGY',
  companyName: 'Aishlee Technology',
  tagline: 'The Study of Super-Intelligence',
  domain: 'aisology.win',
  webUrl: 'https://aisology.win',
  crmUrl: 'https://crm.aisology.win',
  apiUrl: 'https://api.aisology.win',
  cdnUrl: 'https://cdn.aisology.win',
  r2Url: 'https://r2.aisology.win',
} as const;

export const OFFICIAL_EMAILS = {
  hello: 'hello@aisology.win',
  support: 'support@aisology.win',
  admin: 'admin@aisology.win',
  privacy: 'privacy@aisology.win',
  legal: 'legal@aisology.win',
  partners: 'partners@aisology.win',
  grievance: 'grievance@aisology.win',
  security: 'security@aisology.win',
  info: 'info@aisology.win',
  noreply: 'noreply@aisology.win',
} as const;

export const ADMIN_EMAILS = [
  OFFICIAL_EMAILS.admin,
  'aishleetechnology@gmail.com',
] as const;

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  process.env.API_URL ||
  BRAND.apiUrl;

export const WABA_PHONE_NUMBER = "916381029380"; // SuprO Official WABA

export const endpoints = {
  authCheck: `${API_URL}/api/auth/check`,
  authVerify: `${API_URL}/api/auth/otp/verify`,
  authPinSet: `${API_URL}/api/auth/pin/set`,
  authPinLogin: `${API_URL}/api/auth/pin`,
  updateProfile: `${API_URL}/api/profile/update`,
};
