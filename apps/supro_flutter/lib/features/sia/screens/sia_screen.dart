import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:speech_to_text/speech_to_text.dart' as stt;
import 'package:url_launcher/url_launcher.dart';
import '../../../core/aisology_3d_brand.dart';
import '../../../core/env.dart';
import '../../../core/math_format.dart';
import '../widgets/sia_commodity_tab.dart';
import '../widgets/sia_letter_tab.dart';
import '../widgets/sia_news_tab.dart';

class SiaScreen extends StatefulWidget {
  final bool isGuestPreview;
  const SiaScreen({super.key, this.isGuestPreview = false});

  @override
  State<SiaScreen> createState() => _SiaScreenState();
}

class _SiaScreenState extends State<SiaScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabCtrl;
  final TextEditingController _msgController = TextEditingController();
  final TextEditingController _urlController = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  final ImagePicker _picker = ImagePicker();
  final stt.SpeechToText _speech = stt.SpeechToText();

  final List<Map<String, String>> _messages = [
    {
      'role': 'assistant',
      'text':
          'வணக்கம்! நான் SIA AI ToolBox — உங்கள் அன்றாட AI உதவியாளர்.\n\n'
              'கேள்விகள்/சந்தேகங்கள், புகைப்படம், PDF/இணைய இணைப்பு சுருக்கம், தினசரி செய்தி, கடிதம் (PDF), மற்றும் பால் / பூ கணக்குகளை இங்கே பயன்படுத்தலாம்.',
    }
  ];

  bool _isLoading = false;
  bool _isListening = false;
  String _userPhone = '';
  String _userName = '';
  String _attachedImgB64 = '';
  String _attachedImgName = '';
  String _askMode = 'doubt'; // 'doubt' | 'summary' | 'detailed'
  String _aiTierLabel = 'Checking Profile Gemini Key...';
  bool _needsGeminiBanner = false;
  bool _showUrlBar = false;

  static const List<Map<String, String>> _eduQuickPrompts = [
    {'label': '🎓 TNEA / NEET', 'prompt': 'My 12th cutoff is 185 (BC). Suggest top Tamil Nadu Engineering Colleges & TNEA counseling steps.'},
    {'label': '📚 300×8 Routine', 'prompt': 'Give me a crisp 8-hour study plan for school boards and entrance exams.'},
    {'label': '💰 Scholarships', 'prompt': 'List top Tamil Nadu & Central Government scholarships for students.'},
    {'label': '✍️ Explain Simply', 'prompt': 'Explain step-by-step how to solve quadratic equations with a simple example.'},
  ];

  String get _base => AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(length: 4, vsync: this);
    _loadUserAndAiStatus();
  }

  Future<void> _loadUserAndAiStatus() async {
    final prefs = await SharedPreferences.getInstance();
    final phone = prefs.getString('user_phone') ?? '';
    final name = prefs.getString('user_name') ?? '';
    if (mounted) {
      setState(() {
        _userPhone = phone;
        _userName = name;
      });
    }
    try {
      final res = await http
          .get(Uri.parse('$_base/api/sia/toolbox/status?phone=${Uri.encodeComponent(phone)}'))
          .timeout(const Duration(seconds: 6));
      if (res.statusCode == 200 && mounted) {
        final st = jsonDecode(res.body) as Map<String, dynamic>;
        final ok = st['is_admin'] == true || st['has_personal_gemini_key'] == true;
        setState(() {
          _aiTierLabel = (st['mode_label'] ?? 'SIA ToolBox').toString();
          _needsGeminiBanner = !ok;
        });
      }
    } catch (_) {}
  }

  @override
  void dispose() {
    _speech.stop();
    _tabCtrl.dispose();
    _msgController.dispose();
    _urlController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _pickPhoto(ImageSource source) async {
    try {
      final picked = await _picker.pickImage(source: source, imageQuality: 75, maxWidth: 1280);
      if (picked == null) return;
      final bytes = await picked.readAsBytes();
      if (mounted) {
        setState(() {
          _attachedImgB64 = base64Encode(bytes);
          _attachedImgName = picked.name;
        });
      }
    } catch (_) {}
  }

  Future<void> _toggleMic() async {
    if (_isListening) {
      await _speech.stop();
      if (mounted) setState(() => _isListening = false);
      return;
    }
    try {
      final ok = await _speech.initialize();
      if (!ok) return;
      final isTa = mounted && Localizations.localeOf(context).languageCode == 'ta';
      if (mounted) setState(() => _isListening = true);
      await _speech.listen(
        localeId: isTa ? 'ta_IN' : 'en_IN',
        listenOptions: stt.SpeechListenOptions(),
        onResult: (r) {
          if (mounted) setState(() => _msgController.text = r.recognizedWords);
        },
      );
    } catch (_) {
      if (mounted) setState(() => _isListening = false);
    }
  }

  Future<void> _sendMessage([String? quickText]) async {
    final typed = quickText ?? _msgController.text.trim();
    final urlTxt = _urlController.text.trim();
    final hasImg = _attachedImgB64.isNotEmpty;
    final text = typed.isNotEmpty
        ? typed
        : (urlTxt.isNotEmpty
            ? 'Summarize and explain this link (${_askMode == 'detailed' ? 'detailed' : 'summary'})'
            : (hasImg ? 'Solve and explain this photo / document step-by-step.' : ''));
    if (text.isEmpty || _isLoading) return;

    setState(() {
      _messages.add({
        'role': 'user',
        'text': '${urlTxt.isNotEmpty ? '[🔗 $urlTxt]\n' : ''}${hasImg ? '[📸 $_attachedImgName]\n' : ''}$text',
      });
      _msgController.clear();
      _isLoading = true;
    });
    _scrollToBottom();

    try {
      final prefs = await SharedPreferences.getInstance();
      final localKey = prefs.getString('gemini_api_key') ?? '';
      final imgPayload = _attachedImgB64;
      setState(() {
        _attachedImgB64 = '';
        _attachedImgName = '';
      });

      final langCode = (mounted && Localizations.localeOf(context).languageCode == 'ta') ? 'ta' : 'en';
      final res = await http
          .post(
            Uri.parse('$_base/api/sia/toolbox/ask'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'phone': _userPhone,
              'query': text,
              'mode': urlTxt.isNotEmpty && _askMode == 'doubt' ? 'summary' : _askMode,
              'url': urlTxt,
              'language': langCode,
              'gemini_api_key': localKey,
              if (imgPayload.isNotEmpty) 'imageBase64': imgPayload,
            }),
          )
          .timeout(const Duration(seconds: 30));

      String reply = 'Unable to reach SIA ToolBox right now. Please try again.';
      if (res.statusCode == 200 || res.statusCode == 400) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        reply = (data['reply'] ?? data['error'] ?? reply).toString();
        if (data['needs_gemini_key'] == true && mounted) {
          setState(() => _needsGeminiBanner = true);
        }
      }
      if (mounted) {
        setState(() => _messages.add({'role': 'assistant', 'text': reply}));
      }
    } catch (_) {
      if (mounted) {
        setState(() => _messages.add({'role': 'assistant', 'text': 'Connection error. Please check your internet and try again.'}));
      }
    } finally {
      if (mounted) {
        setState(() => _isLoading = false);
        _scrollToBottom();
      }
    }
  }

  void _scrollToBottom() {
    Future.delayed(const Duration(milliseconds: 120), () {
      if (_scrollController.hasClients) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Widget _buildAskTab() {
    return Column(
      children: [
        Container(
          margin: const EdgeInsets.fromLTRB(12, 8, 12, 0),
          padding: const EdgeInsets.all(9),
          decoration: BoxDecoration(
            color: const Color(0xFF0F172A),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFA78BFA).withValues(alpha: 0.35)),
          ),
          child: Row(
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: Image.asset('assets/vis_sia_helper.jpg', width: 90, height: 50, fit: BoxFit.cover),
              ),
              const SizedBox(width: 10),
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('🧰 4 Everyday AI Tools in One Screen', style: TextStyle(color: Color(0xFFD8B4FE), fontSize: 11.5, fontWeight: FontWeight.w900)),
                    SizedBox(height: 2),
                    Text('Snap Doubt • Today News • Letter PDF • Live Milk/Flower Ledger', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(color: Color(0xFFCBD5E1), fontSize: 10)),
                  ],
                ),
              ),
            ],
          ),
        ),
        if (_needsGeminiBanner)
          Container(
            margin: const EdgeInsets.fromLTRB(12, 8, 12, 0),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: const Color(0xFF10B981).withValues(alpha: 0.1),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.4)),
            ),
            child: Row(
              children: [
                const Expanded(
                  child: Text('🔑 Add free Gemini API Key in Profile for SIA ToolBox AI', style: TextStyle(color: Color(0xFF6EE7B7), fontSize: 11, fontWeight: FontWeight.w700)),
                ),
                TextButton(
                  onPressed: () => launchUrl(Uri.parse('https://aistudio.google.com/apikey'), mode: LaunchMode.externalApplication),
                  style: TextButton.styleFrom(minimumSize: Size.zero, padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4)),
                  child: const Text('Get Key ↗', style: TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w800)),
                ),
                TextButton(
                  onPressed: () => context.go('/profile'),
                  style: TextButton.styleFrom(minimumSize: Size.zero, padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4)),
                  child: const Text('Save', style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w800)),
                ),
              ],
            ),
          ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
          child: Row(
            children: _eduQuickPrompts.map((p) {
              return Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ActionChip(
                  backgroundColor: const Color(0xFF0F172A),
                  side: const BorderSide(color: Color(0xFF1E293B)),
                  label: Text(p['label']!, style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 11)),
                  onPressed: () => _sendMessage(p['prompt']!),
                ),
              );
            }).toList(),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            children: [
              ChoiceChip(
                label: const Text('Doubt', style: TextStyle(fontSize: 10.5)),
                selected: _askMode == 'doubt',
                selectedColor: const Color(0xFF10B981),
                onSelected: (_) => setState(() => _askMode = 'doubt'),
              ),
              const SizedBox(width: 6),
              ChoiceChip(
                label: const Text('Summary', style: TextStyle(fontSize: 10.5)),
                selected: _askMode == 'summary',
                selectedColor: const Color(0xFF38BDF8),
                onSelected: (_) => setState(() => _askMode = 'summary'),
              ),
              const SizedBox(width: 6),
              ChoiceChip(
                label: const Text('Detailed', style: TextStyle(fontSize: 10.5)),
                selected: _askMode == 'detailed',
                selectedColor: const Color(0xFFA78BFA),
                onSelected: (_) => setState(() => _askMode = 'detailed'),
              ),
              const Spacer(),
              TextButton.icon(
                onPressed: () => setState(() => _showUrlBar = !_showUrlBar),
                icon: const Icon(LucideIcons.link, size: 13, color: Color(0xFF38BDF8)),
                label: Text(_showUrlBar ? 'Hide Link' : 'Paste Link/PDF URL', style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11)),
              ),
            ],
          ),
        ),
        if (_showUrlBar)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 6),
            child: TextField(
              controller: _urlController,
              style: const TextStyle(color: Colors.white, fontSize: 12.5),
              decoration: InputDecoration(
                hintText: 'https://... (Paste article, study link or PDF URL)',
                hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11.5),
                filled: true,
                fillColor: const Color(0xFF0F172A),
                contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Color(0xFF1E293B))),
              ),
            ),
          ),
        Expanded(
          child: ListView.builder(
            controller: _scrollController,
            padding: const EdgeInsets.all(12),
            itemCount: _messages.length,
            itemBuilder: (ctx, i) {
              final m = _messages[i];
              final isUser = m['role'] == 'user';
              return Align(
                alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
                child: Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(12),
                  constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.84),
                  decoration: BoxDecoration(
                    color: isUser ? const Color(0xFF10B981) : const Color(0xFF0F172A),
                    borderRadius: BorderRadius.circular(16),
                    border: isUser ? null : Border.all(color: const Color(0xFF1E293B)),
                  ),
                  child: Text(
                    isUser ? (m['text'] ?? '') : formatReadableMath(m['text'] ?? ''),
                    style: TextStyle(
                      color: isUser ? const Color(0xFF060A14) : Colors.white,
                      fontSize: 13.5,
                      height: 1.4,
                      fontWeight: isUser ? FontWeight.w600 : FontWeight.normal,
                    ),
                  ),
                ),
              );
            },
          ),
        ),
        if (_isLoading)
          const LinearProgressIndicator(color: Color(0xFF10B981), backgroundColor: Color(0xFF0F172A)),
        if (_attachedImgName.isNotEmpty)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            color: const Color(0xFF0F172A),
            child: Row(
              children: [
                const Icon(LucideIcons.image, size: 14, color: Color(0xFF38BDF8)),
                const SizedBox(width: 6),
                Expanded(child: Text(_attachedImgName, style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11), overflow: TextOverflow.ellipsis)),
                IconButton(
                  icon: const Icon(LucideIcons.x, size: 14, color: Color(0xFF94A3B8)),
                  onPressed: () => setState(() {
                    _attachedImgB64 = '';
                    _attachedImgName = '';
                  }),
                ),
              ],
            ),
          ),
        SafeArea(
          top: false,
          child: Container(
            padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
            decoration: const BoxDecoration(
              color: Color(0xFF0D1526),
              border: Border(top: BorderSide(color: Color(0xFF1E293B))),
            ),
            child: Row(
              children: [
                IconButton(
                  icon: const Icon(LucideIcons.camera, color: Color(0xFF38BDF8), size: 19),
                  tooltip: 'Camera / Snap Question',
                  onPressed: () => _pickPhoto(ImageSource.camera),
                ),
                IconButton(
                  icon: const Icon(LucideIcons.image, color: Color(0xFFA78BFA), size: 19),
                  tooltip: 'Pick Gallery Photo',
                  onPressed: () => _pickPhoto(ImageSource.gallery),
                ),
                IconButton(
                  icon: Icon(_isListening ? LucideIcons.micOff : LucideIcons.mic, color: _isListening ? Colors.redAccent : const Color(0xFF10B981), size: 19),
                  tooltip: 'Voice',
                  onPressed: _toggleMic,
                ),
                Expanded(
                  child: TextField(
                    controller: _msgController,
                    style: const TextStyle(color: Colors.white, fontSize: 13),
                    onSubmitted: (_) => _sendMessage(),
                    decoration: const InputDecoration(
                      hintText: 'Ask doubts, summarize link or photo...',
                      hintStyle: TextStyle(color: Color(0xFF64748B), fontSize: 12),
                      border: InputBorder.none,
                    ),
                  ),
                ),
                IconButton(
                  icon: const Icon(LucideIcons.send, color: Color(0xFF10B981), size: 19),
                  onPressed: () => _sendMessage(),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final isTa = Localizations.localeOf(context).languageCode == 'ta';
    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      bottomNavigationBar: widget.isGuestPreview ? const AisologyBrandFooter() : null,
      appBar: AppBar(
        backgroundColor: const Color(0xFF0D1526),
        elevation: 0,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('SIA AI ToolBox', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w900, color: Colors.white)),
            Text(_aiTierLabel, style: const TextStyle(fontSize: 10, color: Color(0xFF34D399)), overflow: TextOverflow.ellipsis),
          ],
        ),
        actions: [
          if (widget.isGuestPreview || _userPhone.isEmpty)
            TextButton.icon(
              onPressed: () => context.go('/login'),
              icon: const Icon(LucideIcons.lockOpen, color: Color(0xFF10B981), size: 15),
              label: const Text('Sign In', style: TextStyle(color: Color(0xFF10B981), fontSize: 12, fontWeight: FontWeight.bold)),
            ),
        ],
        bottom: TabBar(
          controller: _tabCtrl,
          isScrollable: true,
          tabAlignment: TabAlignment.start,
          indicatorColor: const Color(0xFF10B981),
          labelColor: const Color(0xFF10B981),
          unselectedLabelColor: const Color(0xFF94A3B8),
          labelStyle: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
          tabs: const [
            Tab(text: '🧠 Ask / Link / Photo'),
            Tab(text: '📰 Daily News'),
            Tab(text: '✉️ Letter PDF'),
            Tab(text: '🥛 Milk & 🌸 Flower'),
          ],
        ),
      ),
      body: TabBarView(
        controller: _tabCtrl,
        children: [
          _buildAskTab(),
          SiaNewsTab(
            userPhone: _userPhone,
            isTa: isTa,
            onNeedsGeminiKey: () {
              if (mounted) setState(() => _needsGeminiBanner = true);
            },
          ),
          SiaLetterTab(
            userPhone: _userPhone,
            userName: _userName,
            isTa: isTa,
            onNeedsGeminiKey: () {
              if (mounted) setState(() => _needsGeminiBanner = true);
            },
          ),
          SiaCommodityTab(userPhone: _userPhone),
        ],
      ),
    );
  }
}
