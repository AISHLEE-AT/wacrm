/// AISOLOGY Daily Education & Opportunity News Model
/// Mirrors the `daily_news` table focused on Learning, Exams & Admissions.

class DailyNewsItem {
  final String id;
  final String module; // teacho | testo | jobo | admissions | general
  final String title;
  final String description;
  final String? imageUrl;
  final String sourceName;
  final String link;
  final String publishedDate;
  final String loadedDate;
  final String dataType; // rss | govt_api | exam_alert
  final Map<String, dynamic>? extraData;

  DailyNewsItem({
    required this.id,
    required this.module,
    required this.title,
    required this.description,
    this.imageUrl,
    required this.sourceName,
    required this.link,
    required this.publishedDate,
    required this.loadedDate,
    this.dataType = 'rss',
    this.extraData,
  });

  factory DailyNewsItem.fromJson(Map<String, dynamic> json) {
    return DailyNewsItem(
      id: json['id'] ?? '',
      module: json['module'] ?? 'teacho',
      title: json['title'] ?? '',
      description: json['description'] ?? '',
      imageUrl: json['image_url'],
      sourceName: json['source_name'] ?? '',
      link: json['link'] ?? '',
      publishedDate: json['published_date'] ?? '',
      loadedDate: json['loaded_date'] ?? '',
      dataType: json['data_type'] ?? 'rss',
      extraData: json['extra_data'],
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'module': module,
      'title': title,
      'description': description,
      'image_url': imageUrl,
      'source_name': sourceName,
      'link': link,
      'published_date': publishedDate,
      'loaded_date': loadedDate,
      'data_type': dataType,
      'extra_data': extraData,
    };
  }

  factory DailyNewsItem.fromGovtData({
    required String module,
    required String title,
    required String description,
    required String sourceName,
    String dataType = 'govt_api',
    Map<String, dynamic>? extraData,
  }) {
    final today = DateTime.now();
    final dateStr =
        '${today.year}-${today.month.toString().padLeft(2, '0')}-${today.day.toString().padLeft(2, '0')}';
    return DailyNewsItem(
      id: '',
      module: module,
      title: title,
      description: description,
      sourceName: sourceName,
      link: '',
      publishedDate: dateStr,
      loadedDate: dateStr,
      dataType: dataType,
      extraData: extraData,
    );
  }
}

class ModuleInfo {
  static const Map<String, Map<String, dynamic>> modules = {
    'teacho': {'label': 'TutO Study', 'color': 0xFF6366f1, 'icon': 0xe80c},
    'testo': {'label': 'TestO Exams', 'color': 0xFFec4899, 'icon': 0xe3f0},
    'jobo': {'label': 'Youth & Careers', 'color': 0xFF3b82f6, 'icon': 0xe838},
    'admissions': {'label': 'Admissions', 'color': 0xFF10b981, 'icon': 0xe559},
    'general': {'label': 'Education News', 'color': 0xFF94a3b8, 'icon': 0xe8b2},
  };

  static int getColor(String module) =>
      (modules[module]?['color'] as int?) ?? 0xFF94a3b8;

  static String getLabel(String module) =>
      (modules[module]?['label'] as String?) ?? 'Education';
}
