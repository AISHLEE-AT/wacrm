import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../core/env.dart';

class MainsWritingScreen extends StatefulWidget {
  const MainsWritingScreen({super.key});

  @override
  State<MainsWritingScreen> createState() => _MainsWritingScreenState();
}

class _MainsWritingScreenState extends State<MainsWritingScreen> {
  final _questionCtrl = TextEditingController();
  final _answerCtrl = TextEditingController();
  final _answerKeyCtrl = TextEditingController();
  final ImagePicker _picker = ImagePicker();

  bool _loading = true;
  bool _submitting = false;
  String _phone = '';
  String _track = 'class_10';
  String _evaluationMode = 'descriptive';
  int _maxMarks = 15;
  String _imgB64 = '';
  String _imgName = '';
  Map<String, dynamic>? _latestEval;
  List<Map<String, dynamic>> _history = [];

  @override
  void initState() {
    super.initState();
    _loadPromptAndHistory();
  }

  @override
  void dispose() {
    _questionCtrl.dispose();
    _answerCtrl.dispose();
    _answerKeyCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadPromptAndHistory() async {
    setState(() => _loading = true);
    try {
      final prefs = await SharedPreferences.getInstance();
      _phone = (prefs.getString('user_phone') ?? prefs.getString('user-phone') ?? '').trim();
      final roleClass = prefs.getString('student-academic-class') ?? 'class_10';
      if (roleClass.isNotEmpty) _track = roleClass;
      if (_phone.length >= 10) {
        final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
        final [sfRes, histRes] = await Future.wait([
          http.get(Uri.parse('$base/api/edu/spoonfeed/today?phone=${Uri.encodeComponent(_phone)}')).timeout(const Duration(seconds: 8)),
          http.get(Uri.parse('$base/api/edu/mains/history?phone=${Uri.encodeComponent(_phone)}')).timeout(const Duration(seconds: 8)),
        ]);
        if (sfRes.statusCode == 200) {
          final sf = jsonDecode(sfRes.body) as Map<String, dynamic>;
          final wp = sf['mission']?['today_writing_prompt'];
          if (wp is Map && _questionCtrl.text.trim().isEmpty) {
            _questionCtrl.text = (wp['prompt_en'] ?? '').toString();
            _maxMarks = int.tryParse((wp['max_marks'] ?? 15).toString()) ?? 15;
          }
        }
        if (histRes.statusCode == 200) {
          final hd = jsonDecode(histRes.body) as Map<String, dynamic>;
          final rows = (hd['submissions'] as List?) ?? [];
          if (mounted) {
            setState(() {
              _history = rows.map((e) => Map<String, dynamic>.from(e as Map)).toList();
            });
          }
        }
      }
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _pickCopyImage(ImageSource src) async {
    try {
      final picked = await _picker.pickImage(source: src, maxWidth: 1600, imageQuality: 85);
      if (picked == null) return;
      final bytes = await File(picked.path).readAsBytes();
      if (mounted) {
        setState(() {
          _imgB64 = base64Encode(bytes);
          _imgName = picked.name;
        });
      }
    } catch (_) {}
  }

  Future<void> _submitEvaluation() async {
    final ans = _answerCtrl.text.trim();
    if (_phone.length < 10) return;
    if (ans.isEmpty && _imgB64.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Write an answer or attach your handwritten sheet photo first.')),
      );
      return;
    }
    setState(() => _submitting = true);
    try {
      final prefs = await SharedPreferences.getInstance();
      final gemKey = prefs.getString('gemini_api_key') ?? '';
      final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      final res = await http.post(
        Uri.parse('$base/api/edu/mains/evaluate'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'phone': _phone,
          'track': _track,
          'question_text': _questionCtrl.text.trim(),
          'max_marks': _maxMarks,
          'answer_text': ans,
          'evaluation_mode': _evaluationMode,
          if (_answerKeyCtrl.text.trim().isNotEmpty) 'answer_key': _answerKeyCtrl.text.trim(),
          if (_imgB64.isNotEmpty) 'image_base64': _imgB64,
          if (gemKey.isNotEmpty) 'gemini_api_key': gemKey,
        }),
      ).timeout(const Duration(seconds: 26));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        if (mounted) {
          setState(() {
            _latestEval = data['submission'] is Map ? Map<String, dynamic>.from(data['submission'] as Map) : null;
            _imgB64 = '';
            _imgName = '';
          });
        }
        await _loadPromptAndHistory();
      }
    } catch (_) {}
    if (mounted) setState(() => _submitting = false);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF060A14),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0D1526),
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, color: Colors.white),
          onPressed: () => context.canPop() ? context.pop() : context.go('/'),
        ),
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('AISOLOGY Mains & Writing Lab', style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800)),
            Text('The Study of Super-Intelligence · Rubric Grading', style: TextStyle(color: Color(0xFF10B981), fontSize: 10.5)),
          ],
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator(color: Color(0xFF10B981)))
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                _card(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text('Writing / Mains Prompt', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
                          DropdownButton<int>(
                            value: _maxMarks,
                            dropdownColor: const Color(0xFF0E1729),
                            style: const TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.w700, fontSize: 12),
                            underline: const SizedBox(),
                            items: const [
                              DropdownMenuItem(value: 5, child: Text('5 Marks (Board)')),
                              DropdownMenuItem(value: 10, child: Text('10 Marks')),
                              DropdownMenuItem(value: 15, child: Text('15 Marks (Mains)')),
                              DropdownMenuItem(value: 250, child: Text('250 Marks Paper')),
                            ],
                            onChanged: (v) {
                              if (v != null) setState(() => _maxMarks = v);
                            },
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          ChoiceChip(
                            label: const Text('✍️ Answer Sheet', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700)),
                            selected: _evaluationMode == 'descriptive',
                            selectedColor: const Color(0xFF10B981),
                            onSelected: (_) => setState(() => _evaluationMode = 'descriptive'),
                          ),
                          const SizedBox(width: 8),
                          ChoiceChip(
                            label: const Text('🔘 OMR Bubble Scan', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700)),
                            selected: _evaluationMode == 'omr',
                            selectedColor: const Color(0xFF38BDF8),
                            onSelected: (_) => setState(() => _evaluationMode = 'omr'),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      if (_evaluationMode == 'omr') ...[
                        TextField(
                          controller: _answerKeyCtrl,
                          style: const TextStyle(color: Colors.white, fontSize: 12.5),
                          decoration: _inputDeco('Optional Answer Key (e.g. 1:A, 2:C, 3:B, 4:D...)'),
                        ),
                        const SizedBox(height: 8),
                      ],
                      TextField(
                        controller: _questionCtrl,
                        maxLines: 3,
                        style: const TextStyle(color: Colors.white, fontSize: 13),
                        decoration: _inputDeco('Question or derivation prompt...'),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            child: OutlinedButton.icon(
                              onPressed: () => _pickCopyImage(ImageSource.camera),
                              icon: const Icon(LucideIcons.camera, size: 15),
                              label: const Text('Camera Sheet', style: TextStyle(fontSize: 12)),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: OutlinedButton.icon(
                              onPressed: () => _pickCopyImage(ImageSource.gallery),
                              icon: const Icon(LucideIcons.image, size: 15),
                              label: const Text('Upload Copy', style: TextStyle(fontSize: 12)),
                            ),
                          ),
                        ],
                      ),
                      if (_imgName.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Text('📸 Attached: $_imgName', style: const TextStyle(color: Color(0xFF34D399), fontSize: 12)),
                        ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _answerCtrl,
                        maxLines: 5,
                        style: const TextStyle(color: Colors.white, fontSize: 13),
                        decoration: _inputDeco('Write Intro -> Subheadings -> Citations -> Conclusion, or upload handwritten copy above...'),
                      ),
                      const SizedBox(height: 12),
                      SizedBox(
                        width: double.infinity,
                        child: ElevatedButton.icon(
                          onPressed: _submitting ? null : _submitEvaluation,
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF10B981),
                            foregroundColor: Colors.black,
                            textStyle: const TextStyle(fontWeight: FontWeight.w800),
                          ),
                          icon: const Icon(LucideIcons.sparkles, size: 16),
                          label: Text(_submitting ? 'Evaluating Rubric...' : 'Evaluate with Examiner Rubric (+50 XP)'),
                        ),
                      ),
                    ],
                  ),
                ),
                if (_latestEval != null) ...[
                  const SizedBox(height: 14),
                  _buildEvalCard(_latestEval!, expandedModel: true),
                ],
                const SizedBox(height: 18),
                const Text('Past Evaluated Copies', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
                const SizedBox(height: 8),
                if (_history.isEmpty)
                  _card(child: const Text('No evaluated copies yet. Submit today’s prompt above.', style: TextStyle(color: Colors.white60, fontSize: 13)))
                else
                  ..._history.map((s) => Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: _buildEvalCard(s),
                      )),
              ],
            ),
    );
  }

  Widget _buildEvalCard(Map<String, dynamic> sub, {bool expandedModel = false}) {
    final feedback = (sub['ai_feedback'] ?? '').toString();
    final model = (sub['model_answer'] ?? '').toString();
    return _card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('${sub['paper_code'] ?? 'Evaluation'}', style: const TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.w800, fontSize: 13)),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                decoration: BoxDecoration(color: const Color(0x2810B981), borderRadius: BorderRadius.circular(999)),
                child: Text('${sub['score_awarded'] ?? 0} / ${sub['max_marks'] ?? 15} Marks', style: const TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.w800, fontSize: 11.5)),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text('${sub['question_text'] ?? ''}', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13)),
          if (feedback.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(feedback, style: const TextStyle(color: Colors.white70, fontSize: 12.5, height: 1.45)),
          ],
          if (model.isNotEmpty)
            ExpansionTile(
              initiallyExpanded: expandedModel,
              tilePadding: EdgeInsets.zero,
              title: const Text('📖 View Model Answer Skeleton', style: TextStyle(color: Color(0xFF34D399), fontSize: 12.5, fontWeight: FontWeight.w700)),
              children: [
                Align(
                  alignment: Alignment.centerLeft,
                  child: Text(model, style: const TextStyle(color: Colors.white70, fontSize: 12, height: 1.45)),
                ),
              ],
            ),
        ],
      ),
    );
  }

  Widget _card({required Widget child}) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: const Color(0xFF0E1729),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: Colors.white12),
        ),
        child: child,
      );

  InputDecoration _inputDeco(String hint) => InputDecoration(
        hintText: hint,
        hintStyle: const TextStyle(color: Colors.white38, fontSize: 12.5),
        filled: true,
        fillColor: const Color(0xFF131D33),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      );
}
