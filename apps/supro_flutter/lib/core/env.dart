// lib/core/env.dart — Centralized Environment & URL Configuration for SuprO Flutter
// Exact replica of apps/mobile/src/config/env.ts

class AppEnv {
  // ─── Brand Identity (AISOLOGY — The Study of Super-Intelligence · Aishlee Technology) ───
  static const String brandName = 'AISOLOGY';
  static const String companyName = 'Aishlee Technology';
  static const String domainShort = 'aisology.win';
  static const String tagline = 'The Study of Super-Intelligence';
  static const String brandFooterText =
      'AISOLOGY — The Study of Super-Intelligence · Powered by Aishlee Technology';
  static const String brandDescription =
      'AISOLOGY — The Study of Super-Intelligence by Aishlee Technology. LKG–12 & college 365×8 lessons, timed CBT mock exams, bilingual AI doubt solving & admissions.';

  // ─── Synchronized Release Version (Matches packages/shared/parity-manifest.json) ───
  static const String appVersion = '3.3.5';

  // ─── Aisology Cloudflare + OCI Unified Endpoints ───
  static const String apiUrl = 'https://api.aisology.win';     // OCI Express Backend (Webhooks, WebSockets, APIs)
  static const String crmUrl = 'https://crm.aisology.win';     // Web CRM App & WebViews
  static const String authUrl = 'https://api.aisology.win';    // 100% OCI Backend (Zero Vercel)
  static const String cdnUrl = 'https://cdn.aisology.win';     // Static CDN & Web Portals
  static const String r2Url = 'https://r2.aisology.win';       // Cloudflare R2 Course Assets & APKs

  // ─── Official Custom Email Addresses (@aisology.win) ───
  static const String helloEmail = 'hello@aisology.win';
  static const String supportEmail = 'support@aisology.win';
  static const String adminEmail = 'admin@aisology.win';
  static const String privacyEmail = 'privacy@aisology.win';
  static const String legalEmail = 'legal@aisology.win';
  static const String partnersEmail = 'partners@aisology.win';
  static const String grievanceEmail = 'grievance@aisology.win';
  static const String securityEmail = 'security@aisology.win';
  static const String infoEmail = 'info@aisology.win';
  static const String noreplyEmail = 'noreply@aisology.win';
  static const List<String> adminEmails = [adminEmail, 'aishleetechnology@gmail.com'];

  // ─── WhatsApp Integration Numbers ───
  static const String wabaPhone = '916381029380';
  static const String adminPhone = '916381029380';
  static const List<String> adminPhones = ['6381029380', '916381029380', '9486335870', '919486335870'];

  // ─── Payment Configuration ───
  static const String adminUpi = '6381029380@hdfcbank';
}
