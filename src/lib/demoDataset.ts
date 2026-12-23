// Reproducible demonstration dataset aligned with ResearchX AI PDF Section 7:
// "Predicting student academic performance using machine learning"

function mulberry32(seed: number) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalSample(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function generateDemoStudentCSV(): string {
  const rng = mulberry32(20260420);
  const header = 'student_id,attendance_pct,study_hours_week,prior_gpa,sleep_hours,practice_tests,exam_score';
  const lines = [header];

  for (let i = 1; i <= 120; i++) {
    const id = `STU-${String(i).padStart(3, '0')}`;
    const attendance = Math.min(100, Math.max(52, 81 + normalSample(rng) * 11));
    const studyHours = Math.min(34, Math.max(3, 14.5 + normalSample(rng) * 5.8 + (attendance - 81) * 0.14));
    const priorGpa = Math.min(4.0, Math.max(1.8, 3.05 + normalSample(rng) * 0.48));
    const sleepHours = Math.min(9.5, Math.max(4.5, 6.9 + normalSample(rng) * 0.95));
    const practiceTests = Math.min(10, Math.max(0, Math.round(4.6 + (studyHours / 6.5) + normalSample(rng) * 1.4)));
    // Data-generating relationship with realistic unexplained variance (noise sd ~ 5.2)
    const rawScore =
      18.5 +
      0.31 * attendance +
      1.05 * studyHours +
      6.8 * priorGpa +
      1.15 * sleepHours +
      1.35 * practiceTests +
      normalSample(rng) * 5.2;
    const examScore = Math.min(100, Math.max(32, rawScore));

    lines.push(
      [
        id,
        attendance.toFixed(1),
        studyHours.toFixed(1),
        priorGpa.toFixed(2),
        sleepHours.toFixed(1),
        String(practiceTests),
        examScore.toFixed(1),
      ].join(',')
    );
  }
  return lines.join('\n');
}

export const DEMO_PROJECT_TEMPLATE = {
  title: 'Predicting Student Academic Performance Using ML',
  domain: 'Educational Data Mining',
  researchQuestion:
    'To what extent do class attendance, weekly study hours, prior GPA, sleep duration, and practice testing predict final university examination scores, and what machine learning evaluation plan minimizes overfitting?',
  objectives:
    'Quantify linear relationships via descriptive statistics, Pearson correlation, and OLS regression; synthesize recent educational ML literature; formulate testable hypotheses; and design a validated Random Forest vs. linear baseline evaluation protocol.',
  constraints:
    'Avoid data leakage from final-term scores; clearly distinguish statistical correlation from causal claims; disclose synthetic demo cohort provenance.',
  targetVariable: 'exam_score',
  predictorVariables: ['attendance_pct', 'study_hours_week', 'prior_gpa', 'sleep_hours', 'practice_tests'],
  datasetName: 'student_performance_cohort_n120.csv',
};
