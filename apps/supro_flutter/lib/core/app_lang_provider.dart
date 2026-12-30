import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

const String _kAppLangKey = 'supro_lang';

class AppLangNotifier extends Notifier<String> {
  @override
  String build() {
    _load();
    return 'en';
  }

  Future<void> _load() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString(_kAppLangKey);
      if (saved != null && (saved == 'ta' || saved == 'en')) {
        state = saved;
      }
    } catch (_) {}
  }

  Future<void> toggle() async {
    final next = state == 'ta' ? 'en' : 'ta';
    state = next;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_kAppLangKey, next);
    } catch (_) {}
  }

  Future<void> setLang(String code) async {
    final next = code == 'ta' ? 'ta' : 'en';
    state = next;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_kAppLangKey, next);
    } catch (_) {}
  }
}

final appLangProvider = NotifierProvider<AppLangNotifier, String>(
  AppLangNotifier.new,
);
