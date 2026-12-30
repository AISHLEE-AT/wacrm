/// Lightweight Unicode & LaTeX Math Formatter for low-weight Flutter UI
String formatReadableMath(String raw) {
  if (raw.isEmpty) return raw;
  var out = raw
      .replaceAll(r'$$', '')
      .replaceAll(r'\,', ' ')
      .replaceAll(r'\;', ' ')
      .replaceAll(r'\text{', '')
      .replaceAll(r'\mathrm{', '')
      .replaceAll(r'\implies', '⇒')
      .replaceAll(r'\rightarrow', '→')
      .replaceAll(r'\leftarrow', '←')
      .replaceAll(r'\le', '≤')
      .replaceAll(r'\ge', '≥')
      .replaceAll(r'\ne', '≠')
      .replaceAll(r'\approx', '≈')
      .replaceAll(r'\times', '×')
      .replaceAll(r'\div', '÷')
      .replaceAll(r'\pm', '±')
      .replaceAll(r'\cdot', '·')
      .replaceAll(r'\infty', '∞')
      .replaceAll(r'\Delta', 'Δ')
      .replaceAll(r'\Omega', 'Ω')
      .replaceAll(r'\theta', 'θ')
      .replaceAll(r'\alpha', 'α')
      .replaceAll(r'\beta', 'β')
      .replaceAll(r'\gamma', 'γ')
      .replaceAll(r'\lambda', 'λ')
      .replaceAll(r'\mu', 'μ')
      .replaceAll(r'\nu', 'ν')
      .replaceAll(r'\pi', 'π')
      .replaceAll(r'\phi_0', 'φ₀')
      .replaceAll(r'\phi', 'φ')
      .replaceAll(r'\int_0^1', '∫₀¹')
      .replaceAll(r'\int', '∫')
      .replaceAll(r'\sum', '∑')
      .replaceAll(r'\det', 'det');

  // \frac{a}{b} -> (a)/(b)
  out = out.replaceAllMapped(
    RegExp(r'\\frac\{([^{}]+)\}\{([^{}]+)\}'),
    (m) => '(${m.group(1)})/(${m.group(2)})',
  );
  // \sqrt{x} -> √(x)
  out = out.replaceAllMapped(
    RegExp(r'\\sqrt\{([^{}]+)\}'),
    (m) => '√(${m.group(1)})',
  );
  // Matrix pmatrix -> [ a b ; c d ]
  out = out
      .replaceAll(r'\begin{pmatrix}', '[ ')
      .replaceAll(r'\end{pmatrix}', ' ]')
      .replaceAll(r'\\', ' ; ');

  // Strip remaining inline math $...$ markers cleanly
  out = out.replaceAllMapped(
    RegExp(r'\$([^$\n]{1,180})\$'),
    (m) => m.group(1) ?? '',
  );

  // Common exponents & subscripts
  out = out
      .replaceAll('^2', '²')
      .replaceAll('^3', '³')
      .replaceAll('^{-1}', '⁻¹')
      .replaceAll('_{max}', 'ₘₐₓ')
      .replaceAll('_{eq}', 'ₑq')
      .replaceAll('{', '')
      .replaceAll('}', '');
  return out;
}
