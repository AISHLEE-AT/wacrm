/**
 * Official Custom Email Taxonomy for SuprO by Aisology (aisology.win)
 * Inbound routing configured via Cloudflare Email Routing -> verified destination inbox.
 * Outbound transactional emails use Cloudflare Email Sending (cf-bounce.aisology.win).
 */

const OFFICIAL_EMAILS = {
  hello: process.env.EMAIL_HELLO || 'hello@aisology.win',
  support: process.env.EMAIL_SUPPORT || 'support@aisology.win',
  admin: process.env.EMAIL_ADMIN || 'admin@aisology.win',
  privacy: process.env.EMAIL_PRIVACY || 'privacy@aisology.win',
  legal: process.env.EMAIL_LEGAL || 'legal@aisology.win',
  partners: process.env.EMAIL_PARTNERS || 'partners@aisology.win',
  grievance: process.env.EMAIL_GRIEVANCE || 'grievance@aisology.win',
  security: process.env.EMAIL_SECURITY || 'security@aisology.win',
  info: process.env.EMAIL_INFO || 'info@aisology.win',
  noreply: process.env.EMAIL_NOREPLY || 'noreply@aisology.win',
};

const ADMIN_EMAILS = [
  OFFICIAL_EMAILS.admin,
  'aishleetechnology@gmail.com',
];

module.exports = {
  OFFICIAL_EMAILS,
  ADMIN_EMAILS,
};
