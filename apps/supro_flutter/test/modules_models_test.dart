import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:supro_flutter/features/career/screens/career_hub_screen.dart';

void main() {
  test('JobAlertItem parses educational and youth opportunity JSON cleanly', () {
    final item = JobAlertItem.fromJson({
      'title': 'TNPSC Group 2 & Admissions Scholarship Drive',
      'org': 'TNPSC / State Education Board',
      'location': 'Tamil Nadu',
      'type': 'TN Govt',
      'vacancies': '2,327',
      'deadline': '2026-06-30',
      'qualification': 'Any Degree / Class 12+',
      'url': 'https://tnpsc.gov.in',
      'badgeColorHex': '0xFF10B981',
    });

    expect(item.title, contains('TNPSC'));
    expect(item.org, 'TNPSC / State Education Board');
    expect(item.badgeColor, const Color(0xFF10B981));
  });
}
