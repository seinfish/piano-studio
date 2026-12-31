import type { BasicsLesson } from './types';

export const BASICS_LESSONS: BasicsLesson[] = [
  {
    id: 'find-middle-c',
    title: { en: 'Find Middle C', sv: 'Hitta mitt-C' },
    subtitle: { en: 'Use the 2 black keys as your map', sv: 'Använd de 2 svarta tangenterna som karta' },
    instruction: {
      en: 'Look near the middle of your piano for a group of 2 black keys. Play the white key just to the left — that is C! Play it 3 times.',
      sv: 'Leta nära mitten av pianot efter en grupp med 2 svarta tangenter. Spela den vita tangenten precis till vänster — det är C! Spela den 3 gånger.',
    },
    tip: {
      en: 'On the staff, Middle C sits on its own little ledger line below the 5 lines.',
      sv: 'På notsystemet sitter mitt-C på sin egen lilla hjälplinje under de 5 linjerna.',
    },
    highlightBlackKeyGroups: true,
    notes: [
      { pitch: 'C4', beats: 1, finger: 1 },
      { pitch: 'C4', beats: 1, finger: 1 },
      { pitch: 'C4', beats: 2, finger: 1 },
    ],
  },
  {
    id: 'five-fingers',
    title: { en: 'Your 5 Piano Fingers', sv: 'Dina 5 pianofingrar' },
    subtitle: { en: 'Walk up C – D – E – F – G', sv: 'Vandra upp C – D – E – F – G' },
    instruction: {
      en: 'Rest thumb (1) on C and one finger on each next white key up to G (5). Walk up and back down!',
      sv: 'Lägg tummen (1) på C och ett finger på varje vit tangent upp till G (5). Vandra upp och ner igen!',
    },
    tip: {
      en: 'Keep your fingers gently curved, as if holding a small bubble.',
      sv: 'Håll fingrarna mjukt böjda, som om du håller i en liten bubbla.',
    },
    notes: [
      { pitch: 'C4', beats: 1, finger: 1 },
      { pitch: 'D4', beats: 1, finger: 2 },
      { pitch: 'E4', beats: 1, finger: 3 },
      { pitch: 'F4', beats: 1, finger: 4 },
      { pitch: 'G4', beats: 1, finger: 5 },
      { pitch: 'F4', beats: 1, finger: 4 },
      { pitch: 'E4', beats: 1, finger: 3 },
      { pitch: 'D4', beats: 1, finger: 2 },
      { pitch: 'C4', beats: 2, finger: 1 },
    ],
  },
  {
    id: 'reading-steps',
    title: { en: 'Reading Up & Down', sv: 'Läsa upp & ner' },
    subtitle: { en: 'Right on the piano = Up on the page', sv: 'Höger på pianot = Upp på notbladet' },
    instruction: {
      en: 'Watch the notes climb from line to space to line as you move right, then step back down.',
      sv: 'Se hur tonerna klättrar från linje till mellanrum till linje när du går åt höger, och sedan ner igen.',
    },
    tip: {
      en: 'When two notes are neighbors (line → space), play the very next finger!',
      sv: 'När två toner är grannar (linje → mellanrum), spela nästa finger bredvid!',
    },
    notes: [
      { pitch: 'C4', beats: 1, finger: 1 },
      { pitch: 'D4', beats: 1, finger: 2 },
      { pitch: 'E4', beats: 1, finger: 3 },
      { pitch: 'D4', beats: 1, finger: 2 },
      { pitch: 'E4', beats: 1, finger: 3 },
      { pitch: 'F4', beats: 1, finger: 4 },
      { pitch: 'E4', beats: 1, finger: 3 },
      { pitch: 'D4', beats: 1, finger: 2 },
      { pitch: 'C4', beats: 2, finger: 1 },
    ],
  },
  {
    id: 'skip-a-key',
    title: { en: 'Small Leaps', sv: 'Små hopp' },
    subtitle: { en: 'Skip one key: C – E – G', sv: 'Hoppa över en tangent: C – E – G' },
    instruction: {
      en: 'Play fingers 1, 3, and 5 (C, E, G). Together these three notes make a bright C chord!',
      sv: 'Spela finger 1, 3 och 5 (C, E, G). Tillsammans bildar de tre tonerna ett fint C-ackord!',
    },
    tip: {
      en: 'Notice that C, E, and G are all on lines—skipping the spaces in between!',
      sv: 'Lägg märke till att C, E och G alla sitter på linjer—du hoppar över mellanrummen!',
    },
    notes: [
      { pitch: 'C4', beats: 1, finger: 1 },
      { pitch: 'E4', beats: 1, finger: 3 },
      { pitch: 'G4', beats: 2, finger: 5 },
      { pitch: 'E4', beats: 1, finger: 3 },
      { pitch: 'C4', beats: 2, finger: 1 },
    ],
  },
];
