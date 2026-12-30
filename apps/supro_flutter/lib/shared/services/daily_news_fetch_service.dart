import 'package:http/http.dart' as http;
import '../models/daily_news_item.dart';

class DailyNewsFetchService {

  // ─── RSS FEED CONFIG ───────────────────────────────────────────────────────
  static const List<Map<String, String>> _rssFeeds = [
    // General — PIB India
    {
      'module': 'general',
      'name': 'PIB India',
      'url': 'https://pib.gov.in/newsite/rssenglish.aspx',
    },
    // General — The Hindu National
    {
      'module': 'general',
      'name': 'The Hindu National',
      'url': 'https://www.thehindu.com/news/national/feeder/default.rss',
    },
    // General — The Hindu Tamil Nadu
    {
      'module': 'general',
      'name': 'The Hindu TN',
      'url': 'https://www.thehindu.com/news/national/tamil-nadu/feeder/default.rss',
    },
    // TeachO — Education
    {
      'module': 'teacho',
      'name': 'Dinamalar Kalvi',
      'url': 'https://www.dinamalar.com/rss_kalvi.asp',
    },
    // Admissions & Youth Careers
    {
      'module': 'jobo',
      'name': 'Dinamalar Thozil',
      'url': 'https://www.dinamalar.com/rss_thozil.asp',
    },
  ];

  // ─── MAIN FETCH (Education & Exam Alerts Only) ─────────────────────────────

  static Future<List<DailyNewsItem>> fetchAll({
    void Function(String status)? onStatus,
  }) async {
    onStatus?.call('Fetching education & exam alerts RSS feeds...');
    final rssItems = await _fetchAllRss();
    onStatus?.call('✅ Fetched ${rssItems.length} educational alerts');
    return rssItems;
  }

  /// Fetch only RSS items for a specific module (used for targeted refresh)
  static Future<List<DailyNewsItem>> fetchForModule(String module) async {
    final feeds =
        _rssFeeds.where((f) => f['module'] == module).toList();
    return await _fetchRssFeeds(feeds);
  }

  // ─── RSS PARSER ────────────────────────────────────────────────────────────

  static Future<List<DailyNewsItem>> _fetchAllRss() async {
    return await _fetchRssFeeds(_rssFeeds);
  }

  static Future<List<DailyNewsItem>> _fetchRssFeeds(
      List<Map<String, String>> feeds) async {
    final List<DailyNewsItem> results = [];
    final today = _todayString();

    for (final feed in feeds) {
      try {
        final response = await http
            .get(Uri.parse(feed['url']!))
            .timeout(const Duration(seconds: 12));

        if (response.statusCode != 200) continue;

        // Simple XML parsing without the xml package
        final body = response.body;
        final itemMatches =
            RegExp(r'<item>(.*?)</item>', dotAll: true).allMatches(body);

        for (final match in itemMatches) {
          final itemXml = match.group(1) ?? '';

          final title = _extractXmlTag(itemXml, 'title');
          final link = _extractXmlTag(itemXml, 'link');
          final pubDate = _extractXmlTag(itemXml, 'pubDate');
          String desc = _extractXmlTag(itemXml, 'description');

          // Extract image from enclosure or description
          String? imageUrl;
          final enclosureMatch =
              RegExp(r'<enclosure[^>]+url="([^"]+)"').firstMatch(itemXml);
          if (enclosureMatch != null) {
            imageUrl = enclosureMatch.group(1);
          } else {
            final imgMatch =
                RegExp(r'src="([^"]+\.(jpg|jpeg|png|webp))"', caseSensitive: false)
                    .firstMatch(desc);
            if (imgMatch != null) imageUrl = imgMatch.group(1);
          }

          // Clean description HTML
          desc = desc.replaceAll(RegExp(r'<[^>]*>|&[^;]+;'), '').trim();
          if (desc.length > 200) desc = '${desc.substring(0, 200)}...';

          if (title.isNotEmpty) {
            results.add(DailyNewsItem(
              id: '',
              module: feed['module']!,
              title: title.trim(),
              description: desc,
              imageUrl: imageUrl,
              sourceName: feed['name']!,
              link: link.trim(),
              publishedDate: pubDate.trim(),
              loadedDate: today,
              dataType: 'rss',
            ));
          }
        }
      } catch (e) {
        print('RSS fetch error [${feed['name']}]: $e');
      }
    }

    return results;
  }

  // ─── HELPER ───────────────────────────────────────────────────────────────

  static String _todayString() {
    final now = DateTime.now();
    return '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
  }

  static String _extractXmlTag(String xml, String tag) {
    final match =
        RegExp('<$tag>(?:<![\\[CDATA[)?(.*?)(?:]>)?</$tag>', dotAll: true)
            .firstMatch(xml);
    if (match != null) return match.group(1) ?? '';
    // Also try CDATA
    final cdataMatch =
        RegExp('<$tag><!\\[CDATA\\[(.*?)\\]\\]></$tag>', dotAll: true)
            .firstMatch(xml);
    return cdataMatch?.group(1) ?? '';
  }
}
