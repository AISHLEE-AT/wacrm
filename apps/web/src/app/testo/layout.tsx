import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'TestO 300×8 Exam Arena',
  description:
    'AISOLOGY — The Study of Super-Intelligence by Aishlee Technology (aisology.win). Timed +4/-1 CBT mock exams & 300-day daily study capsules for LKG–12, NEET, JEE, TNPSC & UPSC.',
  alternates: { canonical: 'https://aisology.win/testo/' },
};

export default function TestOLayout({ children }: { children: ReactNode }) {
  return children;
}
