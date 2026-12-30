import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:speech_to_text/speech_to_text.dart' as stt;
import '../../../core/aisology_3d_brand.dart';
import '../../../core/env.dart';

class SiaScreen extends StatefulWidget {
  final bool isGuestPreview;
  const SiaScreen({super.key, this.isGuestPreview = false});

  @override
  State<SiaScreen> createState() => _SiaScreenState();
}

class _SiaScreenState extends State<SiaScreen> {
  final TextEditingController _msgController = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  final ImagePicker _picker = ImagePicker();
  final stt.SpeechToText _speech = stt.SpeechToText();

  final List<Map<String, String>> _messages = [
    {
      'role': 'assistant',
      'text':
          'வணக்கம்! நான் SIA — உங்கள் AISOLOGY கல்வி & கல்லூரி சேர்க்கை ஆலோசகர்.\n\n'
              'LKG–12 பாடம், NEET/JEE/TNPSC சந்தேகங்கள், TNEA/NEET Cutoff, Scholarship மற்றும் Career வழிகாட்டுதலை தமிழ் & ஆங்கிலத்தில் கேளுங்கள்.',
    }
  ];

  bool _isLoading = false;
  bool _isListening = false;
  String _userPhone = '';
  String _attachedImgB64 = '';
  String _attachedImgName = '';

  static const List<Map<String, String>> _eduQuickPrompts = [
    {
      'label': '🎓 TNEA / NEET Cutoff',
      'prompt': 'My 12th cutoff is 185 (BC). Suggest top Tamil Nadu Engineering Colleges & TNEA counseling steps in Tamil & English.',
    },
    {
      'label': '📚 300×8 Study Plan',
      'prompt': 'Give me today’s focused 8-slot study routine for Class 10 / 12 & Competitive Exams with high-yield revision.',
    },
    {
      'label': '💰 Scholarships (Ages 3–25)',
      'prompt': 'List top Tamil Nadu & Central Government scholarships available for School (Class 1–12), UG, PG & Research students.',
    },
    {
      'label': '✍️ Doubt & Derivation Help',
      'prompt': 'Explain Newton’s laws, quadratic equations, and organic chemistry reaction mechanisms with simple memory tricks.',
    },
  ];

  @override
  void initState() {
    super.initState();
    _loadPhone();
  }

  Future<void> _loadPhone() async {
    final prefs = await SharedPreferences.getInstance();
    if (mounted) {
      setState(() => _userPhone = prefs.getString('user_phone') ?? '');
    }
  }

  @override
  void dispose() {
    _speech.stop();
    _msgController.dispose();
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
      if (mounted) setState(() => _isListening = true);
      await _speech.listen(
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
    final hasImg = _attachedImgB64.isNotEmpty;
    final text = typed.isNotEmpty
        ? typed
        : (hasImg ? 'Solve and explain this textbook question / marksheet step-by-step in Tamil & English.' : '');
    if (text.isEmpty || _isLoading) return;

    setState(() {
      _messages.add({'role': 'user', 'text': text});
      _msgController.clear();
      _isLoading = true;
    });
    _scrollToBottom();

    try {
      final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      final imgPayload = _attachedImgB64;
      setState(() {
        _attachedImgB64 = '';
        _attachedImgName = '';
      });

      final res = await http
          .post(
            Uri.parse('$base/api/sia/chat'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'message': text,
              'phone': _userPhone,
              'hub': 'student',
              'context': 'education_admissions_ages_3_25',
              if (imgPayload.isNotEmpty) 'image_base64': imgPayload,
            }),
          )
          .timeout(const Duration(seconds: 25));

      String reply = 'Unable to reach AISOLOGY AI Tutor right now. Please try again.';
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        reply = (data['reply'] ?? data['answer'] ?? data['message'] ?? reply).toString();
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

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      bottomNavigationBar: widget.isGuestPreview ? const AisologyBrandFooter() : null,
      appBar: AppBar(
        backgroundColor: const Color(0xFF0D1526),
        elevation: 0,
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('AISOLOGY · SIA AI Tutor', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white)),
            Text('The Study of Super-Intelligence · aisology.win', style: TextStyle(fontSize: 10.5, color: Color(0xFF34D399))),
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
      ),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
            child: Row(
              children: _eduQuickPrompts.map((p) {
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ActionChip(
                    backgroundColor: const Color(0xFF0F172A),
                    side: const BorderSide(color: Color(0xFF1E293B)),
                    label: Text(p['label']!, style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 11.5)),
                    onPressed: () => _sendMessage(p['prompt']!),
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: ListView.builder(
              controller: _scrollController,
              padding: const EdgeInsets.all(14),
              itemCount: _messages.length,
              itemBuilder: (ctx, i) {
                final m = _messages[i];
                final isUser = m['role'] == 'user';
                return Align(
                  alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
                  child: Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(13),
                    constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.82),
                    decoration: BoxDecoration(
                      color: isUser ? const Color(0xFF10B981) : const Color(0xFF0F172A),
                      borderRadius: BorderRadius.circular(16),
                      border: isUser ? null : Border.all(color: const Color(0xFF1E293B)),
                    ),
                    child: Text(
                      m['text'] ?? '',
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
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 6),
              child: LinearProgressIndicator(color: Color(0xFF10B981), backgroundColor: Color(0xFF0F172A)),
            ),
          if (_attachedImgName.isNotEmpty)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
              color: const Color(0xFF0F172A),
              child: Row(
                children: [
                  const Icon(LucideIcons.image, size: 14, color: Color(0xFF38BDF8)),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(_attachedImgName, style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11), overflow: TextOverflow.ellipsis),
                  ),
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
              padding: const EdgeInsets.fromLTRB(10, 8, 10, 10),
              decoration: const BoxDecoration(
                color: Color(0xFF0D1526),
                border: Border(top: BorderSide(color: Color(0xFF1E293B))),
              ),
              child: Row(
                children: [
                  IconButton(
                    icon: const Icon(LucideIcons.camera, color: Color(0xFF38BDF8), size: 20),
                    tooltip: 'Snap & Solve Textbook / Cutoff Card',
                    onPressed: () => _pickPhoto(ImageSource.camera),
                  ),
                  IconButton(
                    icon: Icon(_isListening ? LucideIcons.micOff : LucideIcons.mic, color: _isListening ? Colors.redAccent : const Color(0xFF10B981), size: 20),
                    tooltip: 'Voice Doubt',
                    onPressed: _toggleMic,
                  ),
                  Expanded(
                    child: TextField(
                      controller: _msgController,
                      style: const TextStyle(color: Colors.white, fontSize: 13.5),
                      onSubmitted: (_) => _sendMessage(),
                      decoration: const InputDecoration(
                        hintText: 'Ask lesson doubt or college admission question...',
                        hintStyle: TextStyle(color: Color(0xFF64748B), fontSize: 12.5),
                        border: InputBorder.none,
                      ),
                    ),
                  ),
                  IconButton(
                    icon: const Icon(LucideIcons.send, color: Color(0xFF10B981), size: 20),
                    onPressed: () => _sendMessage(),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
