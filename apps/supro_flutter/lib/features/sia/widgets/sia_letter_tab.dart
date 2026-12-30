import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/env.dart';

class SiaLetterTab extends StatefulWidget {
  final String userPhone;
  final String userName;
  final bool isTa;
  final VoidCallback onNeedsGeminiKey;

  const SiaLetterTab({
    super.key,
    required this.userPhone,
    required this.userName,
    required this.isTa,
    required this.onNeedsGeminiKey,
  });

  @override
  State<SiaLetterTab> createState() => _SiaLetterTabState();
}

class _SiaLetterTabState extends State<SiaLetterTab> with AutomaticKeepAliveClientMixin {
  String _category = 'official';
  String _letterType = 'leave';
  String _tone = 'formal';
  String _lang = 'en';

  final TextEditingController _senderCtrl = TextEditingController();
  final TextEditingController _addrCtrl = TextEditingController();
  final TextEditingController _recipCtrl = TextEditingController();
  final TextEditingController _subjCtrl = TextEditingController();
  final TextEditingController _detailsCtrl = TextEditingController();

  final TextEditingController _previewSubjCtrl = TextEditingController();
  final TextEditingController _previewBodyCtrl = TextEditingController();

  bool _generating = false;
  int? _activeLetterId;
  String _statusMsg = '';
  List<Map<String, dynamic>> _saved = [];

  String get _base => AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    _senderCtrl.text = widget.userName;
    _lang = widget.isTa ? 'ta' : 'en';
    _loadSavedLetters();
  }

  @override
  void didUpdateWidget(covariant SiaLetterTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.userPhone != oldWidget.userPhone && widget.userPhone.isNotEmpty) {
      _loadSavedLetters();
    }
    if (widget.userName != oldWidget.userName && _senderCtrl.text.isEmpty) {
      _senderCtrl.text = widget.userName;
    }
  }

  @override
  void dispose() {
    _senderCtrl.dispose();
    _addrCtrl.dispose();
    _recipCtrl.dispose();
    _subjCtrl.dispose();
    _detailsCtrl.dispose();
    _previewSubjCtrl.dispose();
    _previewBodyCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadSavedLetters() async {
    if (widget.userPhone.isEmpty) return;
    try {
      final res = await http
          .get(Uri.parse('$_base/api/sia/toolbox/letters?phone=${Uri.encodeComponent(widget.userPhone)}'))
          .timeout(const Duration(seconds: 7));
      if (res.statusCode == 200 && mounted) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        final raw = (data['letters'] as List?) ?? [];
        setState(() => _saved = raw.map((e) => Map<String, dynamic>.from(e as Map)).toList());
      }
    } catch (_) {}
  }

  Future<void> _generateLetter({bool allowTemplate = false}) async {
    setState(() {
      _generating = true;
      _statusMsg = 'Drafting formatted letter...';
    });
    try {
      final res = await http
          .post(
            Uri.parse('$_base/api/sia/toolbox/letter'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'phone': widget.userPhone,
              'category': _category,
              'letterType': _letterType,
              'senderName': _senderCtrl.text.trim(),
              'senderAddress': _addrCtrl.text.trim(),
              'recipientName': _recipCtrl.text.trim(),
              'subject': _subjCtrl.text.trim(),
              'keyPoints': _detailsCtrl.text.trim(),
              'tone': _tone,
              'language': _lang,
              'allowTemplateFallback': allowTemplate,
            }),
          )
          .timeout(const Duration(seconds: 25));
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (data['needs_gemini_key'] == true) {
        widget.onNeedsGeminiKey();
        if (mounted) {
          setState(() => _statusMsg = '🔑 Add Gemini key in Profile, or tap "Quick Template".');
        }
        return;
      }
      if (data['success'] == true && data['letter'] is Map) {
        final l = Map<String, dynamic>.from(data['letter'] as Map);
        if (mounted) {
          setState(() {
            _activeLetterId = int.tryParse('${l['id']}');
            _previewSubjCtrl.text = (l['subject'] ?? '').toString();
            _previewBodyCtrl.text = (l['body_text'] ?? '').toString();
            _statusMsg = '✅ Letter drafted! Edit below and export PDF or Share.';
          });
        }
        await _loadSavedLetters();
      } else {
        if (mounted) setState(() => _statusMsg = '❌ ${data['error'] ?? 'Could not draft letter'}');
      }
    } catch (e) {
      if (mounted) setState(() => _statusMsg = 'Network error: $e');
    } finally {
      if (mounted) setState(() => _generating = false);
    }
  }

  Future<void> _saveEditsAndOpenPdf() async {
    if (_activeLetterId == null) return;
    try {
      await http.put(
        Uri.parse('$_base/api/sia/toolbox/letters/$_activeLetterId'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'subject': _previewSubjCtrl.text.trim(),
          'body_text': _previewBodyCtrl.text,
        }),
      );
    } catch (_) {}
    final pdfUri = Uri.parse('$_base/api/sia/toolbox/letters/$_activeLetterId/pdf');
    await launchUrl(pdfUri, mode: LaunchMode.externalApplication);
  }

  Future<void> _shareWhatsApp() async {
    final s = _previewSubjCtrl.text.trim();
    final b = _previewBodyCtrl.text.trim();
    final pdfLink = _activeLetterId != null ? '\n\n📄 PDF: $_base/api/sia/toolbox/letters/$_activeLetterId/pdf' : '';
    final wa = Uri.parse('https://api.whatsapp.com/send?text=${Uri.encodeComponent('*$s*\n\n$b$pdfLink')}');
    await launchUrl(wa, mode: LaunchMode.externalApplication);
  }

  InputDecoration _dec(String hint) => InputDecoration(
        hintText: hint,
        hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 12),
        filled: true,
        fillColor: const Color(0xFF0F172A),
        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFF1E293B))),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFF1E293B))),
      );

  @override
  Widget build(BuildContext context) {
    super.build(context);
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFF0D1526),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: const Color(0xFF1E293B)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('✉️ Official & Personal AI Letter + PDF', style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w900)),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _category,
                      dropdownColor: const Color(0xFF0F172A),
                      style: const TextStyle(color: Colors.white, fontSize: 12.5),
                      decoration: _dec('Category'),
                      items: const [
                        DropdownMenuItem(value: 'official', child: Text('🏛️ Official')),
                        DropdownMenuItem(value: 'personal', child: Text('💌 Personal')),
                      ],
                      onChanged: (v) => setState(() => _category = v ?? 'official'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _letterType,
                      dropdownColor: const Color(0xFF0F172A),
                      style: const TextStyle(color: Colors.white, fontSize: 12.5),
                      decoration: _dec('Type'),
                      items: const [
                        DropdownMenuItem(value: 'leave', child: Text('Leave Letter')),
                        DropdownMenuItem(value: 'bonafide', child: Text('Bonafide / TC')),
                        DropdownMenuItem(value: 'petition', child: Text('Civic Petition')),
                        DropdownMenuItem(value: 'bank_kyc', child: Text('Bank / KYC')),
                        DropdownMenuItem(value: 'fee_concession', child: Text('Fee Concession')),
                        DropdownMenuItem(value: 'invitation', child: Text('Invitation / Thanks')),
                        DropdownMenuItem(value: 'custom', child: Text('Custom')),
                      ],
                      onChanged: (v) => setState(() => _letterType = v ?? 'leave'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _tone,
                      dropdownColor: const Color(0xFF0F172A),
                      style: const TextStyle(color: Colors.white, fontSize: 12.5),
                      decoration: _dec('Tone'),
                      items: const [
                        DropdownMenuItem(value: 'formal', child: Text('Formal')),
                        DropdownMenuItem(value: 'urgent', child: Text('Urgent')),
                        DropdownMenuItem(value: 'warm', child: Text('Warm')),
                      ],
                      onChanged: (v) => setState(() => _tone = v ?? 'formal'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _lang,
                      dropdownColor: const Color(0xFF0F172A),
                      style: const TextStyle(color: Colors.white, fontSize: 12.5),
                      decoration: _dec('Language'),
                      items: const [
                        DropdownMenuItem(value: 'en', child: Text('English PDF')),
                        DropdownMenuItem(value: 'ta', child: Text('தமிழ் (Tamil)')),
                      ],
                      onChanged: (v) => setState(() => _lang = v ?? 'en'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              TextField(controller: _senderCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _dec('From Name')),
              const SizedBox(height: 8),
              TextField(controller: _addrCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _dec('From Address / Class (optional)')),
              const SizedBox(height: 8),
              TextField(controller: _recipCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _dec('To: Principal / Manager / Authority / Friend')),
              const SizedBox(height: 8),
              TextField(controller: _subjCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _dec('Subject / Purpose')),
              const SizedBox(height: 8),
              TextField(controller: _detailsCtrl, maxLines: 3, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _dec('Key points, dates or details to include...')),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: _generating ? null : () => _generateLetter(allowTemplate: false),
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black, padding: const EdgeInsets.symmetric(vertical: 12)),
                      icon: const Icon(LucideIcons.sparkles, size: 16),
                      label: Text(_generating ? 'Drafting...' : 'AI Draft Letter', style: const TextStyle(fontWeight: FontWeight.w900)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  OutlinedButton(
                    onPressed: _generating ? null : () => _generateLetter(allowTemplate: true),
                    style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFF38BDF8), side: const BorderSide(color: Color(0x5538BDF8)), padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12)),
                    child: const Text('Quick Template', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12)),
                  ),
                ],
              ),
              if (_statusMsg.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(_statusMsg, style: const TextStyle(color: Color(0xFF34D399), fontSize: 12)),
              ],
            ],
          ),
        ),
        if (_activeLetterId != null) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFF0D1526),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.5)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('📄 Edit & Share PDF', style: TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w900)),
                const SizedBox(height: 8),
                TextField(controller: _previewSubjCtrl, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13), decoration: _dec('Subject')),
                const SizedBox(height: 8),
                TextField(controller: _previewBodyCtrl, maxLines: 9, style: const TextStyle(color: Colors.white, fontSize: 12.5, height: 1.4), decoration: _dec('Letter body')),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: ElevatedButton.icon(
                        onPressed: _saveEditsAndOpenPdf,
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF38BDF8), foregroundColor: Colors.black),
                        icon: const Icon(LucideIcons.fileText, size: 15),
                        label: const Text('Download PDF', style: TextStyle(fontWeight: FontWeight.w900)),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: ElevatedButton.icon(
                        onPressed: _shareWhatsApp,
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black),
                        icon: const Icon(LucideIcons.share2, size: 15),
                        label: const Text('WhatsApp', style: TextStyle(fontWeight: FontWeight.w900)),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
        if (_saved.isNotEmpty) ...[
          const SizedBox(height: 14),
          const Text('📚 Saved Letters', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 14)),
          const SizedBox(height: 8),
          ..._saved.map((l) {
            return Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(color: const Color(0xFF0D1526), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFF1E293B))),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('${l['subject'] ?? 'Letter'}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13)),
                        Text('${(l['category'] ?? 'official').toString().toUpperCase()} · To: ${l['recipient'] ?? '-'}', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                      ],
                    ),
                  ),
                  TextButton(
                    onPressed: () {
                      setState(() {
                        _activeLetterId = int.tryParse('${l['id']}');
                        _previewSubjCtrl.text = (l['subject'] ?? '').toString();
                        _previewBodyCtrl.text = (l['body_text'] ?? '').toString();
                      });
                    },
                    child: const Text('Edit', style: TextStyle(color: Color(0xFF34D399))),
                  ),
                  IconButton(
                    icon: const Icon(LucideIcons.fileDown, size: 18, color: Color(0xFF38BDF8)),
                    onPressed: () => launchUrl(Uri.parse('$_base/api/sia/toolbox/letters/${l['id']}/pdf'), mode: LaunchMode.externalApplication),
                  ),
                ],
              ),
            );
          }),
        ],
      ],
    );
  }
}
