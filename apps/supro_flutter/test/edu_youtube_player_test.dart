import 'package:flutter_test/flutter_test.dart';
import 'package:supro_flutter/features/teacho/widgets/edu_youtube_player_sheet.dart';

void main() {
  group('extractEduYouTubeVideoId', () {
    test('extracts ID from youtu.be share link with si tracking param', () {
      expect(
        extractEduYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=share123'),
        equals('dQw4w9WgXcQ'),
      );
    });

    test('extracts ID from watch, shorts, live and embed URLs', () {
      expect(
        extractEduYouTubeVideoId('https://www.youtube.com/watch?v=abc123DEF45&t=42s'),
        equals('abc123DEF45'),
      );
      expect(
        extractEduYouTubeVideoId('https://youtube.com/shorts/xyz987UVW12?feature=share'),
        equals('xyz987UVW12'),
      );
      expect(
        extractEduYouTubeVideoId('https://www.youtube-nocookie.com/embed/mno456PQR78?rel=0'),
        equals('mno456PQR78'),
      );
      expect(
        extractEduYouTubeVideoId('https://youtube.com/live/ijk321LMN65'),
        equals('ijk321LMN65'),
      );
    });

    test('accepts bare 11-char ID and rejects non-YouTube URLs', () {
      expect(extractEduYouTubeVideoId('dQw4w9WgXcQ'), equals('dQw4w9WgXcQ'));
      expect(extractEduYouTubeVideoId('https://example.com/lesson.pdf'), equals(''));
      expect(extractEduYouTubeVideoId(''), equals(''));
    });
  });
}
