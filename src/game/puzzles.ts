export interface Step {
  accept: string[]
  reply?: string
  tolerated?: string[]
}

export interface Puzzle {
  id: string
  name: string
  goal?: string
  fen: string
  steps: Step[]
  hint: string
  lesson: string
  boss?: boolean
}

export const EASY: Puzzle[] = [
  {
    id: 'pasillo',
    name: 'Mate del pasillo',
    fen: '6k1/pp3ppp/1n6/2p5/8/1P6/P1P2PPP/3R2K1 w - - 0 1',
    steps: [{ accept: ['Rd8#'] }],
    hint: 'Sus propios peones le cierran la salida.',
    lesson: 'Un rey encerrado tras sus peones cae ante cualquier torre o dama que llegue a la última fila.',
  },
  {
    id: 'beso',
    name: 'El beso de la muerte',
    fen: 'r1b2rk1/pp3ppp/2p5/6N1/1b6/3Q4/PPP2PPP/R5K1 w - - 0 1',
    steps: [{ accept: ['Qxh7#'] }],
    hint: 'La dama puede pegarse al rey si alguien la protege.',
    lesson: 'La dama protegida, cara a cara con el rey, le quita casi todas las casillas a la vez.',
  },
  {
    id: 'coz',
    name: 'Mate de la coz',
    fen: '3q2rk/pp4pp/2p5/6N1/8/1P6/P4PPP/4R1K1 w - - 0 1',
    steps: [{ accept: ['Nf7#'] }],
    hint: 'Solo una pieza puede saltar por encima de la guardia.',
    lesson: 'Cuando el rey está rodeado por los suyos, el caballo salta la muralla y nadie puede responder.',
  },
  {
    id: 'pastor',
    name: 'Mate del pastor',
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w - - 4 4',
    steps: [{ accept: ['Qxf7#'] }],
    hint: 'La dama y el alfil miran la misma casilla.',
    lesson: 'Alfil y dama apuntan juntos a f7, el punto más débil del rey negro. Casi todo el mundo cae una vez en este mate de cuatro jugadas.',
  },
  {
    id: 'loco',
    name: 'Mate del loco',
    fen: 'rnbqkbnr/ppppp2p/5p2/6p1/3PP3/8/PPP2PPP/RNBQKBNR w - - 0 3',
    steps: [{ accept: ['Qh5#'] }],
    hint: 'Al rey le quedó una diagonal abierta de par en par.',
    lesson: 'Dos avances de peón le abrieron la diagonal al rey. Es el mate más rápido que pueden dar las blancas.',
  },
  {
    id: 'mallorca',
    name: 'La coz de Mallorca',
    fen: 'r1bqkb1r/pp1npppp/2p2n2/8/3PN3/8/PPP1QPPP/R1B1KBNR w - - 3 6',
    steps: [{ accept: ['Nd6#'] }],
    hint: 'El peón de e7 no puede moverse: la dama lo tiene clavado.',
    lesson: 'El peón de e7 está clavado y no puede comerse el caballo. Alekhine lo aprovechó contra un grupo de aficionados en Mallorca.',
  },
  {
    id: 'charreteras',
    name: 'Mate de las charreteras',
    fen: '3rkr2/pp4pp/2p5/8/3b4/7Q/PP3PPP/6K1 w - - 0 1',
    steps: [{ accept: ['Qe6#'] }],
    hint: 'Las torres del rival le estorban a su propio rey.',
    lesson: 'Las dos torres, una a cada lado, parecen las charreteras de un uniforme y le tapan la salida a su rey.',
  },
  {
    id: 'golondrina',
    name: 'Cola de golondrina',
    fen: '3r1r2/pp2k1pp/2p5/5P2/8/1Q6/PP4PP/6K1 w - - 0 1',
    steps: [{ accept: ['Qe6#'] }],
    hint: 'El peón de f5 puede cuidar a la dama.',
    lesson: 'Las torres quedan detrás del rey, abiertas como la cola de una golondrina, y le cierran las dos salidas.',
  },
  {
    id: 'paloma',
    name: 'Cola de paloma',
    fen: '3r4/pb3p1p/1p3kp1/1Q6/8/5N2/PP3PPP/6K1 w - - 0 1',
    steps: [{ accept: ['Qe5#'] }],
    hint: 'Pégate al rey en diagonal, en una casilla que el caballo cuide.',
    lesson: 'La dama protegida solo le deja dos salidas al rey, y las dos las ocupan sus propios peones.',
  },
  {
    id: 'anderssen',
    name: 'Mate de Anderssen',
    fen: '2b2rk1/p4pP1/1p6/2p5/8/8/PB3PP1/2K4R w - - 0 1',
    steps: [{ accept: ['Rh8#'] }],
    hint: 'El peón de g7 cuida la esquina.',
    lesson: 'El peón protege a la torre y el alfil protege al peón. Es una cadena que el rey no puede romper.',
  },
  {
    id: 'mayet',
    name: 'Mate de Mayet',
    fen: '2b2rk1/p4p2/1p4p1/2p5/8/8/PB3PP1/2K4R w - - 0 1',
    steps: [{ accept: ['Rh8#'] }],
    hint: 'Mira hasta dónde llega el alfil de b2.',
    lesson: 'Un alfil lejano sostiene a la torre en la esquina. Karl Mayet fue uno de los siete maestros de Berlín del siglo XIX.',
  },
  {
    id: 'escalera',
    name: 'Mate de la escalera',
    fen: '4k3/R5pp/1R2p3/3pP3/8/1P6/P1P4r/1K6 w - - 0 1',
    steps: [{ accept: ['Rb8#'] }],
    hint: 'Una torre ya cerró la séptima fila.',
    lesson: 'Una torre cierra la séptima fila y la otra remata en la octava. Suele ser el primer mate que se aprende con dos torres.',
  },
]

export const MEDIUM: Puzzle[] = [
  {
    id: 'arabe',
    name: 'Mate árabe',
    fen: '2r2bk1/pp1R4/4p3/3N4/8/1P6/P4PPP/6K1 w - - 0 1',
    steps: [{ accept: ['Nf6+'], reply: 'Kh8' }, { accept: ['Rh7#'] }],
    hint: 'El caballo empuja al rey a la esquina y cuida a la torre.',
    lesson: 'Torre y caballo se protegen entre sí en la esquina. Ya aparecía en manuscritos árabes medievales.',
  },
  {
    id: 'boden',
    name: 'Mate de Boden',
    fen: '2kr3r/pp1n1ppp/2p1p3/8/1b3B2/2N2Q2/PPP1BPPP/2KR3R w - - 0 1',
    steps: [{ accept: ['Qxc6+'], reply: 'bxc6' }, { accept: ['Ba6#'] }],
    hint: 'Entrega lo más valioso para abrir una diagonal.',
    lesson: 'Dos alfiles cruzados sobre un rey enrocado en largo. Samuel Boden lo hizo célebre en Londres, en 1853.',
  },
  {
    id: 'anastasia',
    name: 'Mate de Anastasia',
    fen: 'r4r1k/pb2Nppp/1p6/7Q/8/3R4/PP3PPP/6K1 w - - 0 1',
    steps: [{ accept: ['Qxh7+'], reply: 'Kxh7' }, { accept: ['Rh3#'] }],
    hint: 'El caballo ya vigila las dos salidas. Arrastra al rey a la columna h.',
    lesson: 'El caballo tapa g8 y g6, y la torre remata por la columna. El nombre viene de una novela de 1803.',
  },
  {
    id: 'legal',
    name: 'Mate de Légal',
    fen: 'rn1qkbnr/ppp2p1p/3p2p1/4N3/2B1P3/2N5/PPPP1PPP/R1BbK2R w KQkq - 0 6',
    steps: [{ accept: ['Bxf7+'], reply: 'Ke7' }, { accept: ['Nd5#'] }],
    hint: 'Ya te capturaron la dama. No importa: ataca con las piezas menores.',
    lesson: 'Tres piezas menores valen más que una dama distraída. Légal lo jugó en París en el siglo XVIII.',
  },
  {
    id: 'greco-celada',
    name: 'La celada de Greco',
    fen: 'rn1qkb1r/p1ppp2p/1p3nP1/7Q/3P4/3B4/PPP2PbP/RNB1K1NR w - - 1 7',
    steps: [{ accept: ['gxh7+'], reply: 'Nxh5' }, { accept: ['Bg6#'] }],
    hint: 'Captura con jaque y deja que se coman a la dama.',
    lesson: 'Las negras fueron por la torre de h1 y descuidaron a su rey. Gioachino Greco la dejó escrita hacia 1620.',
  },
  {
    id: 'nueva-york',
    name: 'La dama de Nueva York',
    fen: '2R5/4bppk/1p1p4/5R1P/4PQ2/5P2/r4q1P/7K w - - 5 50',
    steps: [{ accept: ['Qh6+'], reply: 'gxh6' }, { accept: ['Rxf7#'] }],
    hint: 'Regala la dama: con cualquiera de las dos capturas, una torre remata.',
    lesson: 'Magnus Carlsen cerró así el desempate del Mundial de 2016 contra Sergey Karjakin.',
  },
  {
    id: 'dos-contra-uno',
    name: 'Dos contra uno',
    fen: '3r2k1/pp3ppp/2n5/q7/8/1P2R3/P3QPPP/6K1 w - - 0 1',
    steps: [{ accept: ['Re8+'], reply: 'Rxe8' }, { accept: ['Qxe8#'] }],
    hint: 'Cuenta cuántas piezas atacan la última fila y cuántas la cuidan.',
    lesson: 'La última fila tenía un solo defensor y dos atacantes. Entra primero la torre y remata la dama.',
  },
  {
    id: 'greco',
    name: 'Mate de Greco',
    fen: 'r4r1k/ppq3pp/2p5/4N3/2B5/3Q4/PP3PPP/6K1 w - - 0 1',
    steps: [{ accept: ['Ng6+'], reply: 'hxg6' }, { accept: ['Qh3#'] }],
    hint: 'Abre la columna h, aunque te cueste el caballo.',
    lesson: 'El alfil le cierra g8 al rey y el sacrificio del caballo abre la columna para la dama.',
  },
  {
    id: 'bateria',
    name: 'La batería',
    fen: 'r1b1r1k1/pp2bpp1/2p4p/8/8/1P1Q4/P1B2PPP/3R2K1 w - - 0 1',
    steps: [{ accept: ['Qh7+'], reply: 'Kf8' }, { accept: ['Qh8#'] }],
    hint: 'El alfil cuida a la dama en h7.',
    lesson: 'La dama adelante y el alfil atrás, en la misma diagonal. El rey corre y sus propias piezas lo encierran.',
  },
  {
    id: 'lolli',
    name: 'Mate de Lolli',
    fen: 'r4rk1/pb3p1p/1pn2Pp1/8/5Q2/1P6/P4PPP/3R2K1 w - - 0 1',
    steps: [{ accept: ['Qh6'], reply: 'Kh8' }, { accept: ['Qg7#'] }],
    hint: 'Esta vez no hace falta un jaque: acerca la dama.',
    lesson: 'Una jugada sin jaque puede ser la más fuerte. Lolli estudió en el siglo XVIII este remate con un peón metido en f6.',
  },
  {
    id: 'paseo',
    name: 'El paseo del rey',
    fen: 'rn3r2/pbppq1p1/1p2pN2/8/3P2NP/6P1/PPP1BPk1/R3K2R w - - 0 17',
    steps: [{ accept: ['Rh2+'], reply: 'Kg1' }, { accept: ['Kd2#'] }],
    hint: 'Persíguelo con la torre y remata moviendo a tu propio rey.',
    lesson: 'Edward Lasker sacó al rey negro de g8 y lo hizo caminar hasta g1. Fue contra George Thomas, en Londres, en 1912.',
  },
]

export const HARD: Puzzle[] = [
  {
    id: 'philidor',
    name: 'El legado de Philidor',
    fen: 'r2q1rk1/pp3Npp/2p5/8/2Q5/8/PP3PPP/6K1 w - - 0 1',
    steps: [
      { accept: ['Nh6+'], reply: 'Kh8' },
      { accept: ['Qg8+'], reply: 'Rxg8' },
      { accept: ['Nf7#'] },
    ],
    hint: 'Jaque doble, y luego obliga a la torre a encerrar a su rey.',
    lesson: 'Se sacrifica la dama para que el rival construya su propia celda. Termina con la coz del caballo.',
  },
  {
    id: 'damiano',
    name: 'Mate de Damiano',
    fen: 'r4rk1/pp3pp1/2p3P1/8/8/8/PPP2P2/1K1Q3R w - - 0 1',
    steps: [
      { accept: ['Rh8+'], reply: 'Kxh8' },
      { accept: ['Qh1+', 'Qh5+'], reply: 'Kg8' },
      { accept: ['Qh7#'] },
    ],
    hint: 'La torre estorba a la dama. Haz que la torre se vaya con jaque.',
    lesson: 'Entregar la torre le abre la columna a la dama con ganancia de tiempo. Damiano lo publicó en 1512.',
  },
  {
    id: 'reti',
    name: 'El doble jaque de Réti',
    fen: 'rnb1kb1r/pp3ppp/2p5/4q3/4n3/3Q4/PPPB1PPP/2KR1BNR w - - 0 9',
    steps: [
      { accept: ['Qd8+'], reply: 'Kxd8' },
      { accept: ['Bg5+'], reply: 'Kc7' },
      { accept: ['Bd8#'] },
    ],
    hint: 'Arrastra al rey a la columna d y dale dos jaques a la vez.',
    lesson: 'Contra un doble jaque solo sirve mover el rey. Réti se lo jugó a Tartakower en Viena, en 1910.',
  },
  {
    id: 'pillsbury',
    name: 'Mate de Pillsbury',
    fen: 'rn3rk1/p4ppp/bpp2n2/8/8/5Q2/PBP2P1P/1K1R4 w - - 0 1',
    steps: [
      { accept: ['Qxf6'], reply: 'gxf6' },
      { accept: ['Rg1+'], reply: 'Kh8' },
      { accept: ['Bxf6#'] },
    ],
    hint: 'Entrega la dama para abrir la columna g.',
    lesson: 'La torre toma la columna g y el alfil remata desde lejos. Harry Pillsbury fue uno de los grandes atacantes de su época.',
  },
  {
    id: 'molino',
    name: 'El molino',
    fen: 'r4rk1/pb3ppp/1p2p3/8/8/1P1B2R1/PB3PPP/6K1 w - - 0 1',
    steps: [
      { accept: ['Rxg7+'], reply: 'Kh8' },
      { accept: ['Rxh7+'], tolerated: ['Bf6'], reply: 'Kg8' },
      { accept: ['Rh8#'] },
    ],
    hint: 'La torre y el alfil se turnan para dar jaque.',
    lesson: 'Cada vez que la torre se aparta, el alfil da jaque: es el molino. Carlos Torre le hizo uno famoso a Emanuel Lasker en Moscú, en 1925.',
  },
  {
    id: 'cerdos',
    name: 'Los cerdos ciegos',
    fen: '5rk1/1R1R2pp/p3p3/3p4/8/1P6/r4PPP/6K1 w - - 0 1',
    steps: [
      { accept: ['Rxg7+'], reply: 'Kh8' },
      { accept: ['Rxh7+'], reply: 'Kg8' },
      { accept: ['Rbg7#'] },
    ],
    hint: 'Una torre come y la otra espera su turno en la misma fila.',
    lesson: 'Así les dicen a dos torres en la séptima fila, porque se comen todo lo que encuentran.',
  },
]

export const BOSSES: Puzzle[] = [
  {
    id: 'opera',
    name: 'La Ópera de París',
    goal: 'Remata como Morphy: 4 jugadas',
    fen: '4kb1r/p2rqppp/5n2/1B2p1B1/4P3/1Q6/PPP2PPP/2K4R w k - 0 14',
    steps: [
      { accept: ['Rd1'], tolerated: ['Bc4', 'Qc3'], reply: 'Qe6' },
      { accept: ['Bxd7+'], tolerated: ['Bxf6', 'Qc3', 'Qxe6+'], reply: 'Nxd7' },
      { accept: ['Qb8+'], reply: 'Nxb8' },
      { accept: ['Rd8#'] },
    ],
    hint: 'Trae la pieza que falta. Después, entrega todo lo que haga falta.',
    lesson: 'Morphy la jugó en 1858, en un palco de la Ópera de París. Remató con las dos últimas piezas que le quedaban activas.',
    boss: true,
  },
  {
    id: 'inmortal',
    name: 'La Inmortal',
    goal: 'Remata como Anderssen: 3 jugadas',
    fen: 'r1b1k1nr/p2p1ppp/n2B4/1p1NPN1P/6P1/3P1Q2/P1P1K3/q5b1 w - - 2 21',
    steps: [
      { accept: ['Nxg7+'], reply: 'Kd8' },
      { accept: ['Qf6+'], reply: 'Nxf6' },
      { accept: ['Be7#'] },
    ],
    hint: 'Salta con jaque y después entrega la dama.',
    lesson: 'Anderssen se la ganó a Kieseritzky en Londres, en 1851. Entregó las dos torres, un alfil y la dama, y dio mate con tres piezas menores.',
    boss: true,
  },
  {
    id: 'siempreviva',
    name: 'La Siempreviva',
    goal: 'Remata como Anderssen: 4 jugadas',
    fen: '1r2k1r1/pbppnp1p/1b3P2/8/Q7/B1PB1q2/P4PPP/3R2K1 w - - 0 21',
    steps: [
      { accept: ['Qxd7+'], reply: 'Kxd7' },
      { accept: ['Bf5+'], reply: 'Ke8' },
      { accept: ['Bd7+'], reply: 'Kf8' },
      { accept: ['Bxe7#'] },
    ],
    hint: 'Te amenazan mate en g2, así que da jaque en cada jugada. Empieza por la dama.',
    lesson: 'Anderssen contra Dufresne, Berlín, 1852. Las negras estaban a una jugada de dar mate y nunca les llegó el turno.',
    boss: true,
  },
]
