import type { QuizMeta, QuizQuestion } from '@/types/quiz';
import { buildQuizMetaFromQuestions } from '@/lib/storage';

export function createSampleBiologyDeck(): { meta: QuizMeta; questions: QuizQuestion[] } {
  const id = 'sample-neet-high-yield-bio';
  const questions: QuizQuestion[] = [
    {
      id: 'q1',
      index: 0,
      qNum: 1,
      exercise: 'PYQ Drill',
      topic: 'Cell Cycle & Division',
      year: 'NEET 2023',
      code: 'BIO-CC-01',
      question:
        'During which stage of meiosis does crossing over between non-sister chromatids of homologous chromosomes occur?',
      options: ['Leptotene', 'Zygotene', 'Pachytene', 'Diplotene'],
      answer: 3,
      explanation:
        'Crossing over is an enzyme-mediated process (recombinase) that occurs exclusively during the pachytene stage of Prophase I, leading to recombination of genetic material between non-sister chromatids.',
      pageNumber: 1,
      hasDiagram: false,
    },
    {
      id: 'q2',
      index: 1,
      qNum: 2,
      exercise: 'Statement Drill',
      topic: 'Molecular Basis of Inheritance',
      year: 'NEET 2022',
      code: 'BIO-MBI-02',
      question:
        'Given below are two statements regarding DNA packaging in eukaryotes.\nStatement I: Histones are rich in the basic amino acid residues lysine and arginine.\nStatement II: A typical nucleosome contains 200 bp of DNA helix wrapped around a positively charged histone octamer.\nIn light of the above statements, choose the most appropriate answer:',
      options: [
        'Both Statement I and Statement II are correct',
        'Both Statement I and Statement II are incorrect',
        'Statement I is correct but Statement II is incorrect',
        'Statement I is incorrect but Statement II is correct',
      ],
      answer: 1,
      explanation:
        'Lysine and arginine carry positively charged side chains at physiological pH, allowing histones to bind tightly to negatively charged DNA. NCERT Class 12 explicitly states a typical nucleosome contains about 200 base pairs of DNA helix.',
      pageNumber: 1,
      hasDiagram: false,
    },
    {
      id: 'q3',
      index: 2,
      qNum: 3,
      exercise: 'Assertion-Reason',
      topic: 'Human Physiology',
      year: 'NEET 2023',
      code: 'BIO-HP-03',
      question:
        'Assertion (A): The release of ADH (vasopressin) prevents diuresis by increasing water reabsorption from the latter parts of the renal tubule.\nReason (R): An increase in body fluid volume activates osmoreceptors to stimulate the release of ADH from the neurohypophysis.',
      options: [
        'Both (A) and (R) are true and (R) is the correct explanation of (A)',
        'Both (A) and (R) are true but (R) is not the correct explanation of (A)',
        '(A) is true but (R) is false',
        '(A) is false but (R) is true',
      ],
      answer: 3,
      explanation:
        'ADH facilitates water reabsorption from DCT and collecting duct, preventing diuresis (Assertion is true). However, an increase in body fluid volume switches OFF the osmoreceptors and suppresses ADH release—it is excessive fluid loss that stimulates ADH (Reason is false).',
      pageNumber: 2,
      hasDiagram: false,
    },
    {
      id: 'q4',
      index: 3,
      qNum: 4,
      exercise: 'Match Column',
      topic: 'Biomolecules',
      year: 'NEET 2024',
      code: 'BIO-BM-04',
      question:
        'Match List-I with List-II regarding enzyme classes and their catalytic reactions:\nList-I | List-II\nA. Oxidoreductases | I. Linking of two compounds (C-O, C-S, C-N)\nB. Transferases | II. Removal of groups leaving double bonds\nC. Lyases | III. Transfer of a group G between substrates\nD. Ligases | IV. Catalysing oxidoreduction between two substrates',
      options: [
        'A-IV, B-III, C-II, D-I',
        'A-III, B-IV, C-II, D-I',
        'A-IV, B-II, C-III, D-I',
        'A-II, B-III, C-IV, D-I',
      ],
      answer: 1,
      explanation:
        'According to the IUBMB enzyme classification in NCERT Class 11 (Biomolecules): Class 1 Oxidoreductases drive redox reactions (IV); Class 2 Transferases move non-hydrogen groups (III); Class 4 Lyases cleave bonds non-hydrolytically forming double bonds (II); Class 6 Ligases join two molecules using ATP (I).',
      pageNumber: 2,
      hasDiagram: false,
    },
    {
      id: 'q5',
      index: 4,
      qNum: 5,
      exercise: 'PYQ Drill',
      topic: 'Plant Physiology',
      year: 'AIPMT 2015',
      code: 'BIO-PP-05',
      question:
        'In C4 plants, the primary carbon dioxide acceptor molecule present in the mesophyll cells is:',
      options: [
        'Ribulose-1,5-bisphosphate (RuBP)',
        'Phosphoenolpyruvate (PEP)',
        'Oxaloacetic acid (OAA)',
        '3-Phosphoglyceric acid (3-PGA)',
      ],
      answer: 2,
      explanation:
        'In the Hatch-Slack (C4) pathway, the 3-carbon molecule phosphoenolpyruvate (PEP) in mesophyll cells accepts CO₂ via PEP carboxylase (PEPcase) to form the first stable 4-carbon product, oxaloacetic acid (OAA).',
      pageNumber: 3,
      hasDiagram: false,
    },
    {
      id: 'q6',
      index: 5,
      qNum: 6,
      exercise: 'PYQ Drill',
      topic: 'Biotechnology',
      year: 'NEET 2021',
      code: 'BIO-BT-06',
      question:
        'During PCR (Polymerase Chain Reaction), the thermostable DNA polymerase enzyme Taq polymerase is isolated from which bacterium?',
      options: [
        'Escherichia coli',
        'Agrobacterium tumefaciens',
        'Thermus aquaticus',
        'Bacillus thuringiensis',
      ],
      answer: 3,
      explanation:
        'Taq polymerase is extracted from the thermophilic bacterium Thermus aquaticus. Unlike E. coli DNA polymerase, it remains catalytically active during the high-temperature denaturation step (~94 °C) of PCR cycles.',
      pageNumber: 3,
      hasDiagram: false,
    },
    {
      id: 'q7',
      index: 6,
      qNum: 7,
      exercise: 'PYQ Drill',
      topic: 'Cell Cycle & Division',
      year: 'NEET 2020',
      code: 'BIO-CC-07',
      question:
        'Dissolution of the synaptonemal complex and the appearance of X-shaped structures called chiasmata are characteristic of:',
      options: ['Pachytene', 'Diplotene', 'Diakinesis', 'Zygotene'],
      answer: 2,
      explanation:
        'Diplotene marks the dissolution of the synaptonemal complex; recombined homologous chromosomes begin to separate except at crossover sites, creating characteristic X-shaped chiasmata.',
      pageNumber: 4,
      hasDiagram: false,
    },
    {
      id: 'q8',
      index: 7,
      qNum: 8,
      exercise: 'Statement Drill',
      topic: 'Human Physiology',
      year: 'NEET 2022',
      code: 'BIO-HP-08',
      question:
        'Identify the correct statement regarding the resting axonal membrane potential:',
      options: [
        'It is comparatively more permeable to Na⁺ ions than K⁺ ions',
        'It is completely impermeable to negatively charged proteins present in the axoplasm',
        'The sodium-potassium pump transports 2 Na⁺ outwards for 3 K⁺ into the cell',
        'The outer surface possesses a negative charge while the inner surface is positive',
      ],
      answer: 2,
      explanation:
        'At rest, the axonal membrane is much more permeable to K⁺ than Na⁺ and is impermeable to large negatively charged intracellular proteins. The Na⁺/K⁺ pump actively exports 3 Na⁺ and imports 2 K⁺, keeping the outside positive relative to the inside.',
      pageNumber: 4,
      hasDiagram: false,
    },
    {
      id: 'q9',
      index: 8,
      qNum: 9,
      exercise: 'PYQ Drill',
      topic: 'Molecular Basis of Inheritance',
      year: 'NEET 2019',
      code: 'BIO-MBI-09',
      question:
        'Which of the following features of the genetic code allows bacteria to express human insulin genes?',
      options: [
        'Genetic code is unambiguous and specific',
        'Genetic code is degenerate',
        'Genetic code is nearly universal',
        'Genetic code is read in a contiguous fashion without punctuations',
      ],
      answer: 3,
      explanation:
        'Because the genetic code is nearly universal (with minor exceptions in mitochondrial codons and certain protozoans), the same mRNA triplet codes for the same amino acid in both bacteria and humans—making recombinant insulin production possible.',
      pageNumber: 5,
      hasDiagram: false,
    },
    {
      id: 'q10',
      index: 9,
      qNum: 10,
      exercise: 'PYQ Drill',
      topic: 'Plant Physiology',
      year: 'NEET 2021',
      code: 'BIO-PP-10',
      question:
        'How many ATP and NADPH molecules are required for the synthesis of ONE molecule of glucose via the Calvin cycle?',
      options: [
        '12 ATP and 12 NADPH',
        '18 ATP and 12 NADPH',
        '12 ATP and 18 NADPH',
        '6 ATP and 12 NADPH',
      ],
      answer: 2,
      explanation:
        'Each turn of the Calvin cycle fixing 1 CO₂ uses 3 ATP and 2 NADPH. Forming one 6-carbon glucose molecule requires 6 turns, totalling 6 × 3 = 18 ATP and 6 × 2 = 12 NADPH.',
      pageNumber: 5,
      hasDiagram: false,
    },
    {
      id: 'q11',
      index: 10,
      qNum: 11,
      exercise: 'PYQ Drill',
      topic: 'Biotechnology',
      year: 'NEET 2023',
      code: 'BIO-BT-11',
      question:
        'In gel electrophoresis, separated DNA fragments can be visualized after staining with ethidium bromide followed by exposure to:',
      options: [
        'Infrared radiation',
        'Visible bright blue light',
        'UV radiation',
        'X-ray radiation',
      ],
      answer: 3,
      explanation:
        'Ethidium bromide intercalates between DNA base pairs and fluoresces bright orange only when exposed to ultraviolet (UV) radiation, allowing researchers to locate and elute desired DNA bands.',
      pageNumber: 6,
      hasDiagram: false,
    },
    {
      id: 'q12',
      index: 11,
      qNum: 12,
      exercise: 'PYQ Drill',
      topic: 'Biomolecules',
      year: 'NEET 2020',
      code: 'BIO-BM-12',
      question:
        'Which of the following is the most abundant protein in the whole biosphere?',
      options: [
        'Collagen',
        'RuBisCO',
        'Insulin',
        'Trypsin',
      ],
      answer: 2,
      explanation:
        'Collagen is the most abundant protein in the animal world, whereas Ribulose bisphosphate Carboxylase-Oxygenase (RuBisCO) is the single most abundant protein in the entire biosphere due to its massive concentration in photosynthetic plant leaves.',
      pageNumber: 6,
      hasDiagram: false,
    },
  ];

  const meta = buildQuizMetaFromQuestions({
    id,
    title: 'NEET High-Yield Biology — Sample Deck',
    subject: 'Biology',
    mode: 'structured',
    questions,
    verified: true,
    pageCount: 6,
  });

  return { meta, questions };
}
