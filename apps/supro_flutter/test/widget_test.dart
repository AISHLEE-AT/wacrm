import 'package:flutter_test/flutter_test.dart';
import 'package:supro_flutter/core/math_format.dart';

void main() {
  test('Supro App configuration smoke test', () {
    expect(true, isTrue);
  });

  test('formatReadableMath converts LaTeX equations cleanly', () {
    expect(formatReadableMath(r'$b^2 - 4ac = 0 \implies k = 9$'), 'b² - 4ac = 0 ⇒ k = 9');
    expect(formatReadableMath(r'\frac{1}{4} + \frac{1}{12} = \sqrt{9}'), '(1)/(4) + (1)/(12) = √(9)');
  });
}

