import type { Subject } from '@/types/quiz';

const BIO_KEYWORDS = [
  'biology', 'bio', 'zoology', 'botany', 'genetics', 'mbi', 'molecular basis',
  'inheritance', 'anatomy', 'physiology', 'ecology', 'cell', 'meiosis', 'mitosis',
  'biomolecules', 'enzyme', 'dna', 'rna', 'protein', 'plant', 'human', 'neural',
  'endocrine', 'digestion', 'respiration', 'circulation', 'excretion', 'reproduction',
  'biotech', 'biotechnology', 'evolution', 'microbes', 'biodiversity', 'kingdom',
  'morphology', 'photosynthesis', 'hormone', 'chromosome', 'mendel', 'ecosystem',
  'immunity', 'disease', 'tissue', 'locomotion', 'flowering', 'embryo', 'gamete',
];

const PHY_KEYWORDS = [
  'physics', 'phy', 'mechanics', 'kinematics', 'electrostatics', 'optics', 'ray optics',
  'wave optics', 'magnetism', 'magnetic', 'current electricity', 'gravitation', 'gravity',
  'newton', 'friction', 'work energy', 'rotational', 'torque', 'momentum', 'projectile',
  'shm', 'oscillation', 'waves', 'doppler', 'thermodynamics', 'carnot', 'fluid', 'bernoulli',
  'capacitor', 'capacitance', 'resistor', 'circuit', 'ohm', 'kirchhoff', 'faraday', 'lenz',
  'inductance', 'alternating current', 'semiconductor', 'diode', 'transistor', 'logic gate',
  'photoelectric', 'bohr', 'atoms', 'nuclei', 'radioactivity', 'modern physics', 'vector',
  'velocity', 'acceleration', 'momentum', 'electric field', 'potential difference', 'lens',
];

const CHEM_KEYWORDS = [
  'chemistry', 'chem', 'organic', 'inorganic', 'physical chemistry', 'equilibrium',
  'ionic equilibrium', 'chemical equilibrium', 'mole', 'stoichiometry', 'molarity', 'molality',
  'solution', 'colligative', 'raoult', 'electrochemistry', 'nernst', 'kinetics', 'rate law',
  'half life', 'enthalpy', 'entropy', 'gibbs', 'periodic table', 'chemical bonding',
  'hybridization', 'vsepr', 'coordination', 'ligand', 'isomerism', 'goc', 'hydrocarbon',
  'alkane', 'alkene', 'alkyne', 'benzene', 'aromatic', 'alcohol', 'phenol', 'ether',
  'aldehyde', 'ketone', 'carboxylic', 'amine', 'haloalkane', 'haloarene', 'polymer',
  'redox', 'oxidation', 'reduction', 'acid', 'base', 'buffer', 'ph', 's-block', 'p-block',
  'd-block', 'f-block', 'metallurgy', 'solid state', 'surface chemistry', 'colloid',
];

function scoreKeywords(text: string, words: string[]): number {
  let score = 0;
  for (const w of words) {
    const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'i');
    if (re.test(text)) score += w.length >= 8 ? 2 : 1;
  }
  return score;
}

export function detectSubjectFromText(text: string): {
  subject: Subject;
  confidence: 'high' | 'low';
} {
  const sample = (text || '').slice(0, 3500).replace(/[_-]+/g, ' ');
  const bio = scoreKeywords(sample, BIO_KEYWORDS);
  const phy = scoreKeywords(sample, PHY_KEYWORDS);
  const chem = scoreKeywords(sample, CHEM_KEYWORDS);

  const max = Math.max(bio, phy, chem);
  if (max === 0) return { subject: 'Biology', confidence: 'low' };
  if (phy >= bio && phy >= chem && phy > 0) {
    return { subject: 'Physics', confidence: phy >= 2 ? 'high' : 'low' };
  }
  if (chem >= bio && chem >= phy && chem > 0) {
    return { subject: 'Chemistry', confidence: chem >= 2 ? 'high' : 'low' };
  }
  return { subject: 'Biology', confidence: bio >= 2 ? 'high' : 'low' };
}

/**
 * Backward-compatible subject inference for legacy quizzes/attempts missing subject.
 */
export function inferQuizSubject(meta: { subject?: Subject; title?: string }): Subject {
  if (meta.subject === 'Biology' || meta.subject === 'Physics' || meta.subject === 'Chemistry') {
    return meta.subject;
  }
  return detectSubjectFromText(meta.title || '').subject;
}
