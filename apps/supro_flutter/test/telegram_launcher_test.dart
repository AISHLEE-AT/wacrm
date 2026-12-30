import 'package:flutter_test/flutter_test.dart';
import 'package:supro_flutter/core/telegram_launcher.dart';

void main() {
  group('TelegramLauncher.resolveLinks', () {
    test('converts t.me OTP deep link to tg://resolve scheme and mirror', () {
      final links = TelegramLauncher.resolveLinks(
        rawUrl: 'https://t.me/Aishleetech_bot?start=otp_9876543210',
      );
      expect(links.username, 'Aishleetech_bot');
      expect(links.startParam, 'otp_9876543210');
      expect(
        links.tgSchemeUri.toString(),
        'tg://resolve?domain=Aishleetech_bot&start=otp_9876543210',
      );
      expect(
        links.mirrorWebUri.toString(),
        'https://telegram.me/Aishleetech_bot?start=otp_9876543210',
      );
    });

    test('handles plain t.me bot URL and falls back safely', () {
      final links = TelegramLauncher.resolveLinks(
        rawUrl: 'https://t.me/Aishleetech_bot',
      );
      expect(links.username, 'Aishleetech_bot');
      expect(links.startParam, isNull);
      expect(links.tgSchemeUri.toString(), 'tg://resolve?domain=Aishleetech_bot');

      final fallback = TelegramLauncher.resolveLinks(rawUrl: '');
      expect(fallback.username, 'Aishleetech_bot');
      expect(fallback.tgSchemeUri.toString(), 'tg://resolve?domain=Aishleetech_bot');
    });

    test('preserves tg:// URI query parameters cleanly', () {
      final links = TelegramLauncher.resolveLinks(
        rawUrl: 'tg://resolve?domain=Aishleetech_bot&start=study_300',
      );
      expect(links.username, 'Aishleetech_bot');
      expect(links.startParam, 'study_300');
      expect(
        links.tgSchemeUri.toString(),
        'tg://resolve?domain=Aishleetech_bot&start=study_300',
      );
    });
  });
}
