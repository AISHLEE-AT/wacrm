import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

class _CbtExprParser {
  final List<String> tokens;
  int pos = 0;

  _CbtExprParser(this.tokens);

  double parseExpr() {
    double left = parseTerm();
    while (pos < tokens.length && (tokens[pos] == '+' || tokens[pos] == '-')) {
      final op = tokens[pos++];
      final right = parseTerm();
      left = op == '+' ? left + right : left - right;
    }
    return left;
  }

  double parseTerm() {
    double left = parseFactor();
    while (pos < tokens.length && (tokens[pos] == '*' || tokens[pos] == '/')) {
      final op = tokens[pos++];
      final right = parseFactor();
      if (op == '/') {
        if (right == 0) throw const FormatException('Divide by zero');
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  double parseFactor() {
    if (pos >= tokens.length) throw const FormatException('Unexpected end');
    if (tokens[pos] == '-') {
      pos++;
      return -parseFactor();
    }
    if (tokens[pos] == '(') {
      pos++;
      final val = parseExpr();
      if (pos < tokens.length && tokens[pos] == ')') pos++;
      return val;
    }
    final double? v = double.tryParse(tokens[pos++]);
    if (v == null) throw const FormatException('Invalid number');
    return v;
  }
}

/// Evaluates basic calculator expressions safely (+, -, *, /) for CBT exam tools.
double? evaluateCbtCalculatorExpression(String raw) {
  final expr = raw.replaceAll(' ', '');
  if (expr.isEmpty || !RegExp(r'^[0-9+\-*/().]+$').hasMatch(expr)) return null;
  try {
    final tokens = <String>[];
    final buf = StringBuffer();
    for (int i = 0; i < expr.length; i++) {
      final ch = expr[i];
      if ((ch.codeUnitAt(0) >= 48 && ch.codeUnitAt(0) <= 57) || ch == '.') {
        buf.write(ch);
      } else {
        if (buf.isNotEmpty) {
          tokens.add(buf.toString());
          buf.clear();
        }
        tokens.add(ch);
      }
    }
    if (buf.isNotEmpty) tokens.add(buf.toString());

    final parser = _CbtExprParser(tokens);
    final result = parser.parseExpr();
    if (parser.pos != tokens.length || result.isNaN || result.isInfinite) return null;
    return result;
  } catch (_) {
    return null;
  }
}

/// Banking / NTA style Pre-Exam Instruction & Integrity Declaration Sheet.
class TestoCbtDeclarationSheet extends StatefulWidget {
  final Map<String, dynamic> examMeta;
  final VoidCallback? onWatchPreExamVideo;

  const TestoCbtDeclarationSheet({
    super.key,
    required this.examMeta,
    this.onWatchPreExamVideo,
  });

  static Future<bool> show(
    BuildContext context, {
    required Map<String, dynamic> examMeta,
    VoidCallback? onWatchPreExamVideo,
  }) async {
    final agreed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => TestoCbtDeclarationSheet(
        examMeta: examMeta,
        onWatchPreExamVideo: onWatchPreExamVideo,
      ),
    );
    return agreed == true;
  }

  @override
  State<TestoCbtDeclarationSheet> createState() => _TestoCbtDeclarationSheetState();
}

class _TestoCbtDeclarationSheetState extends State<TestoCbtDeclarationSheet> {
  bool _agreed = false;

  @override
  Widget build(BuildContext context) {
    final ex = widget.examMeta;
    final secMap = (ex['security'] as Map?)?.cast<String, dynamic>() ?? const {};
    final isStrict = ex['strict_cbt'] == true;
    final trackTabs = isStrict && (secMap['track_tab_switches'] ?? ex['track_tab_switches'] ?? true) != false;
    final enforceFs = isStrict && (secMap['enforce_fullscreen'] ?? ex['enforce_fullscreen'] ?? true) != false;
    final blockCopy = isStrict && (secMap['block_copy_paste'] ?? ex['block_copy_paste'] ?? true) != false;
    final instructions = (ex['instructions'] as List?)?.map((e) => e.toString()).toList() ??
        [
          isStrict
              ? 'Strictly proctored CBT examination mode enabled.'
              : 'Open Practice CBT mode: proctoring lock disabled for comfortable learning.',
          'Answer key and detailed solutions unlock only after official submission.',
        ];
    final maxViol = ex['max_violations'] ?? 3;
    final durationMins = ((num.tryParse('${ex['duration_seconds'] ?? 1200}') ?? 1200) / 60).round();
    final posMark = ex['positive_mark'] ?? 1;
    final negMark = ex['negative_mark'] ?? 0;
    final totalQs = ex['total_questions'] ?? 10;
    final hasVideo = (ex['youtube_url'] ?? '').toString().trim().isNotEmpty;
    final activeControls = <String>[
      if (enforceFs) 'Screen Focus',
      if (blockCopy) 'Copy Guard',
      if (trackTabs) 'App-Switch Auto-Submit ($maxViol max)',
    ];
    final declText = trackTabs
        ? 'I read all instructions. Active security checks (${activeControls.join(', ')}) apply.'
        : 'I read all instructions. This assessment runs in Open Practice Mode with app-switch locking disabled.';

    return Container(
      decoration: const BoxDecoration(
        color: Color(0xFF0A0F1E),
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
        border: Border(top: BorderSide(color: Color(0xFF1E293B))),
      ),
      padding: EdgeInsets.fromLTRB(16, 14, 16, 16 + MediaQuery.of(context).padding.bottom),
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(color: const Color(0xFF334155), borderRadius: BorderRadius.circular(2)),
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Icon(
                  isStrict ? LucideIcons.shieldCheck : LucideIcons.bookOpen,
                  color: isStrict ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                  size: 20,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        isStrict ? 'SECURE CBT CANDIDATE BRIEFING' : 'OPEN PRACTICE CBT BRIEFING',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w900,
                          color: isStrict ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                        ),
                      ),
                      Text(
                        (ex['exam_title'] ?? 'AISOLOGY CBT').toString(),
                        style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: Colors.white),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(false),
                  icon: const Icon(LucideIcons.x, size: 18, color: Color(0xFF94A3B8)),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                _statPill('Questions', '$totalQs Qs', const Color(0xFF38BDF8)),
                const SizedBox(width: 6),
                _statPill('Duration', '$durationMins Min', const Color(0xFF10B981)),
                const SizedBox(width: 6),
                _statPill('Marks', '+$posMark / -$negMark', const Color(0xFFF59E0B)),
                const SizedBox(width: 6),
                _statPill(
                  'Security',
                  trackTabs ? '$maxViol Viol' : 'Open',
                  trackTabs ? const Color(0xFFF43F5E) : const Color(0xFF38BDF8),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF111827),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFF1E293B)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isStrict ? 'Exam Rules & Proctoring Lock:' : 'Open Practice Mode Instructions:',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Colors.white),
                  ),
                  const SizedBox(height: 6),
                  ...instructions.map(
                    (line) => Padding(
                      padding: const EdgeInsets.only(bottom: 4),
                      child: Text('• $line', style: const TextStyle(fontSize: 11.5, color: Color(0xFFCBD5E1), height: 1.4)),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            InkWell(
              onTap: () => setState(() => _agreed = !_agreed),
              borderRadius: BorderRadius.circular(12),
              child: Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFF10B981).withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.35)),
                ),
                child: Row(
                  children: [
                    Checkbox(
                      value: _agreed,
                      activeColor: const Color(0xFF10B981),
                      onChanged: (v) => setState(() => _agreed = v == true),
                    ),
                    Expanded(
                      child: Text(
                        declText,
                        style: const TextStyle(fontSize: 11.5, color: Colors.white),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                if (hasVideo && widget.onWatchPreExamVideo != null) ...[
                  OutlinedButton.icon(
                    onPressed: widget.onWatchPreExamVideo,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: const Color(0xFFFDA4AF),
                      side: const BorderSide(color: Color(0xFFF43F5E)),
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                    ),
                    icon: const Icon(LucideIcons.play, size: 14),
                    label: const Text('Intro Video', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                  ),
                  const SizedBox(width: 8),
                ],
                Expanded(
                  child: ElevatedButton.icon(
                    onPressed: _agreed ? () => Navigator.of(context).pop(true) : null,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: isStrict ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                      foregroundColor: const Color(0xFF070C18),
                      disabledBackgroundColor: const Color(0xFF1E293B),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    icon: Icon(isStrict ? LucideIcons.lock : LucideIcons.play, size: 15),
                    label: Text(
                      isStrict ? 'Start Secure CBT Now' : 'Start Open Practice CBT',
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w900),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _statPill(String k, String v, Color c) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
        decoration: BoxDecoration(
          color: const Color(0xFF111827),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: c.withValues(alpha: 0.35)),
        ),
        child: Column(
          children: [
            Text(k, style: const TextStyle(fontSize: 9.5, color: Color(0xFF94A3B8))),
            const SizedBox(height: 2),
            Text(v, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900, color: c)),
          ],
        ),
      ),
    );
  }
}

/// On-Screen Calculator & Rough Scratchpad Bottom Sheet for Active CBT Exams.
class TestoToolsModalSheet extends StatefulWidget {
  final bool allowCalculator;
  final String initialScratch;
  final ValueChanged<String> onScratchChanged;

  const TestoToolsModalSheet({
    super.key,
    required this.allowCalculator,
    required this.initialScratch,
    required this.onScratchChanged,
  });

  static Future<void> show(
    BuildContext context, {
    required bool allowCalculator,
    required String initialScratch,
    required ValueChanged<String> onScratchChanged,
  }) {
    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => TestoToolsModalSheet(
        allowCalculator: allowCalculator,
        initialScratch: initialScratch,
        onScratchChanged: onScratchChanged,
      ),
    );
  }

  @override
  State<TestoToolsModalSheet> createState() => _TestoToolsModalSheetState();
}

class _TestoToolsModalSheetState extends State<TestoToolsModalSheet> {
  late final TextEditingController _scratchCtrl;
  final TextEditingController _calcCtrl = TextEditingController();
  String _calcOut = '';

  @override
  void initState() {
    super.initState();
    _scratchCtrl = TextEditingController(text: widget.initialScratch);
  }

  @override
  void dispose() {
    _scratchCtrl.dispose();
    _calcCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
        decoration: const BoxDecoration(
          color: Color(0xFF0A0F1E),
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text('📝 CBT Tools & Rough Pad', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
                IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(LucideIcons.x, color: Colors.white70, size: 18)),
              ],
            ),
            if (widget.allowCalculator) ...[
              const Text('🧮 Basic Exam Calculator (e.g. (125*8)/5)', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
              const SizedBox(height: 6),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _calcCtrl,
                      style: const TextStyle(color: Colors.white, fontSize: 14),
                      decoration: InputDecoration(
                        hintText: 'Enter math expression...',
                        hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 12),
                        filled: true,
                        fillColor: const Color(0xFF111827),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black),
                    onPressed: () {
                      final val = evaluateCbtCalculatorExpression(_calcCtrl.text);
                      setState(() {
                        _calcOut = val == null ? 'Invalid expression' : '= ${val.toStringAsFixed(4).replaceFirst(RegExp(r'\.?0+$'), '')}';
                      });
                    },
                    child: const Text('=', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 16)),
                  ),
                ],
              ),
              if (_calcOut.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 6, bottom: 10),
                  child: Text(_calcOut, style: const TextStyle(color: Color(0xFF6EE7B7), fontWeight: FontWeight.w800, fontSize: 14)),
                ),
            ],
            const Text('Rough Scratchpad', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
            const SizedBox(height: 6),
            TextField(
              controller: _scratchCtrl,
              maxLines: 4,
              onChanged: widget.onScratchChanged,
              style: const TextStyle(color: Colors.white, fontSize: 13),
              decoration: InputDecoration(
                hintText: 'Write intermediate formulas or numbers here...',
                hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 12),
                filled: true,
                fillColor: const Color(0xFF111827),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
