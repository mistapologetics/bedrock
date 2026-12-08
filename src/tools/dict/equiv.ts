// Відповідники українського слова в англійській, грецькій і гебрейській — щоб не треба було вміти писати
// грецькою чи гебрейською: пишете «благодать» — бачите χάρις і חֵן.
// 1) Ключові біблійні поняття — вбудований перелік (українське слово → англійські → номери Стронга).
// 2) Для решти слів — переклади з Вікісловника, а через англійські відповідники — пошук у лексиконі Стронга.
import { byId, byKjv, searchStrong, lexicon, uses, type Strong } from './strongs'
import { enWiki, type UkEntry } from './wiki'

// «українські слова | англійські | номери Стронга»
const RAW = `
Бог, боже|God|G2316 H430 H410
Господь, господь|Lord|G2962 H3068 H136
Єгова, ягве|LORD, Jehovah|H3068
Христос, месія, помазаник|Christ, Messiah, anointed|G5547 H4899
Ісус|Jesus|G2424
благодать|grace, favour|G5485 H2580
ласка|favour, kindness, grace|H2580 G5485 H2617
милість, милосердя, милосердний|mercy, lovingkindness|G1656 H2617 H7356 G3628
любов|love|G26 H160
любити|love|G25 G5368 H157
віра|faith, belief|G4102 H530
вірити, увірувати|believe|G4100 H539
вірність, вірний|faithfulness, faithful|G4103 H530 H539
надія|hope|G1680 H8615 H4268
надіятися, сподіватися|hope|G1679 H6960 H3176
мир, спокій|peace|G1515 H7965
радість|joy|G5479 H8057
радіти|rejoice|G5463 H8055
праведний, справедливий|righteous, just|G1342 H6662
праведність, справедливість|righteousness|G1343 H6666 H6664
виправдання|justification|G1347 G1345
виправдовувати, виправдати|justify|G1344 H6663
гріх|sin|G266 H2403 H2399
грішити, згрішити|sin|G264 H2398
грішник|sinner|G268 H2400
беззаконня, провина|iniquity|G458 H5771
переступ|transgression|G3847 H6588
покаяння|repentance|G3341
каятися, покаятися|repent|G3340 H7725 H5162
навернення, навертатися|conversion, turn|G1994 H7725
спасіння|salvation|G4991 H3444
спасати, спасти|save|G4982 H3467
спаситель|saviour|G4990 H3467
відкуплення, викуп|redemption, ransom|G629 G3083 H1350 H6299
прощення|forgiveness|G859 H5547
прощати, простити|forgive|G863 G5483 H5545
примирення|reconciliation|G2643
очищення, спокута|atonement, cleansing|H3722 H3725 G2434
дух|spirit|G4151 H7307
душа|soul|G5590 H5315
серце|heart|G2588 H3820 H3824
тіло|body|G4983 H1320
плоть|flesh|G4561 H1320
розум|mind, understanding|G3563 H998
совість|conscience|G4893
слово|word|G3056 G4487 H1697
істина, правда|truth|G225 H571
життя|life|G2222 G5590 H2416
смерть|death|G2288 H4194
шеол, пекло|hell, grave, sheol|H7585 G86 G1067
воскресіння|resurrection|G386
церква, громада|church, assembly|G1577 H6951
царство|kingdom|G932 H4438
євангеліє, добра новина|gospel|G2098
апостол|apostle|G652
учень|disciple|G3101
хрестити|baptize|G907
хрещення|baptism|G908
молитва|prayer|G4335 H8605
молитися|pray|G4336 H6419
слава|glory|G1391 H3519
прославляти|glorify|G1392
святий|holy, saint|G40 H6918
святість, святиня|holiness, sanctuary|G42 H6944
освячення|sanctification|G38
освячувати|sanctify|G37 H6942
довготерпіння|longsuffering, patience|G3115
терпіння, витривалість|patience, endurance|G5281
доброта|kindness, goodness|G5544 G19
лагідність, покора|meekness|G4236
смирення, смиренність|humility|G5012 H6038
стриманість|self-control, temperance|G1466
заповіт, завіт|covenant, testament|G1242 H1285
закон|law|G3551 H8451
заповідь|commandment|G1785 H4687
субота|sabbath|G4521 H7676
день|day|G2250 H3117
вічність, вік|age, eternity, forever|G165 H5769
вічний|eternal, everlasting|G166 H5769
небо|heaven|G3772 H8064
земля|earth, land|G1093 H776
світ|world|G2889
людина|man, human|G444 H120
чоловік|man, husband|G435 H376
жінка, дружина|woman, wife|G1135 H802
батько, отець|father|G3962 H1
син|son|G5207 H1121
ангел|angel, messenger|G32 H4397
сатана|Satan|G4567 H7854
диявол|devil|G1228
пророк|prophet|G4396 H5030
пророцтво|prophecy|G4394
священик|priest|G2409 H3548
первосвященик|high priest|G749
храм|temple|G3485 G2411 H1964
скинія, святиня|tabernacle, sanctuary|G4633 H4908 H4720
жертва|sacrifice, offering|G2378 H2077
жертовник|altar|G2379 H4196
кров|blood|G129 H1818
хрест|cross|G4716
розп'ясти, розпинати|crucify|G4717
пришестя, прихід|coming|G3952
суд|judgment|G2920 H4941
судити|judge|G2919 H8199
гнів|wrath, anger|G3709 H639 H2534
мудрість|wisdom|G4678 H2451
знання, пізнання|knowledge|G1108 G1922 H1847
знати, пізнати|know|G1097 H3045
сила|power|G1411 H3581
влада|authority, power|G1849
утішитель|Comforter|G3875
утіха|comfort, consolation|G3874
послух|obedience|G5218
слухати, слухатися|hear, obey|G191 H8085
спілкування, спільнота|fellowship|G2842
служіння|ministry, service|G1248
служитель, диякон|minister, deacon|G1249
служити|serve|G1398 G3000 H5647
раб, слуга|servant, slave|G1401 H5650
старший, пресвітер|elder|G4245 H2205
єпископ, наглядач|bishop, overseer|G1985
новий|new|G2537 H2319
досконалий|perfect|G5046 H8549
побожність|godliness|G2150
страх|fear|G5401 H3374
боятися|fear|G5399 H3372
подяка|thanksgiving|G2169 H8426
хвала|praise|H8416 G136
хвалити|praise|H1984 G134
поклонятися|worship|G4352 H7812
благословення|blessing|G2129 H1293
благословляти|bless|G2127 H1288
блаженний, щасливий|blessed|G3107 H835
прокляття|curse|G2671 H7045
усиновлення|adoption|G5206
спадщина, спадок|inheritance|G2817 H5159
вибраний|elect, chosen|G1588 H972
покликання|calling|G2821
кликати, покликати|call|G2564 H7121
діло|work, deed|G2041 H4639
творити, створити|create|G2936 H1254
створіння, творіння|creation, creature|G2937
образ|image|G1504 H6754
подоба|likeness|G3667 H1823
світло|light|G5457 H216
темрява|darkness|G4655 H2822
хліб|bread|G740 H3899
вино|wine|G3631 H3196
вода|water|G5204 H4325
скеля, камінь|rock, stone|G4073 G3037 H6697 H68
пастир|shepherd|G4166 H7462
вівця|sheep|G4263 H6629
агнець, ягня|lamb|G721 G286 H3532
розпуста, блуд|fornication|G4202
перелюб|adultery|G3430 H5003
ідол|idol|G1497 H6456
неправда, брехня|lie, falsehood|G5579 H8267
добрий|good|G18 H2896
злий, зло|evil|G4190 G2556 H7451
ім'я|name|G3686 H8034
лице, обличчя|face|G4383 H6440
насіння, нащадок|seed, offspring|G4690 H2233
ковчег|ark|G2787 H727 H8392
змій|serpent|G3789 H5175
дорога, путь|way, path|G3598 H1870
стерегти, зберігати|keep|G5083 H8104
цар|king|G935 H4428
пісня|song|G5603 H7892
псалом|psalm|G5568 H4210
пам'ять, пам'ятати|remember|G3415 H2142
обітниця|promise|G1860
свідчення, свідок|witness, testimony|G3141 G3144 H5715
таємниця|mystery|G3466
гора|mountain, mount|G3735 H2022
пустеля, пустиня|wilderness, desert|G2048 H4057
хмара|cloud|G3507 H6051
дерево|tree, wood|G1186 G3586 H6086
море|sea|G2281 H3220
ріка, річка|river|G4215 H5104
вогонь|fire|G4442 H784
місто|city|G4172 H5892
дім, дом, хата|house|G3624 G3614 H1004
народ|people, nation|G2992 G1484 H5971 H1471
брат|brother|G80 H251
сестра|sister|G79 H269
мати|mother|G3384 H517
дочка, донька|daughter|G2364 H1323
дитина|child|G5043 H3206
рука|hand|G5495 H3027
око|eye|G3788 H5869
голос|voice|G5456 H6963
сновидіння, сни|dream|G3677 H2472
видіння|vision|G3705 H2377
`

type Row = { en: string[]; ids: string[] }
let MAP: Map<string, Row> | null = null
const norm = (s: string) => s.toLowerCase().replace(/[́]/g, '').replace(/[’ʼ`]/g, "'").trim()
function table() {
  if (MAP) return MAP
  MAP = new Map()
  for (const line of RAW.trim().split('\n')) {
    const [uk, en, ids] = line.split('|')
    const row = { en: en.split(',').map((s) => s.trim()), ids: ids.trim().split(/\s+/) }
    for (const w of uk.split(',')) if (!MAP.has(norm(w))) MAP.set(norm(w), row)
  }
  return MAP
}
export const curated = (word: string) => table().get(norm(word)) ?? null
/** Номер Стронга → українські слова з переліку (для коротких значень). */
export function curatedIds(): [string, string][] {
  const out: [string, string][] = []
  for (const line of RAW.trim().split('\n')) {
    const [uk, , ids] = line.split('|')
    for (const id of ids.trim().split(/\s+/)) out.push([id, uk.trim()])
  }
  return out
}

export type Equiv = { en: string[]; greek: Strong[]; hebrew: Strong[]; curated: boolean }

/** Англійські слова з глос англійського Вікісловника: «faith, belief (in God)» → faith, belief */
const glossWords = (s: string) =>
  s
    .replace(/\([^)]*\)/g, '')
    .split(/[,;]/)
    .map((x) => x.trim().replace(/^(to|a|an|the)\s+/i, ''))
    .filter((x) => x && x.split(' ').length <= 2 && /^[a-z' -]+$/i.test(x))

export async function equivalents(word: string, entry: UkEntry | null): Promise<Equiv> {
  const c = curated(word) ?? (entry ? curated(entry.title) : null)
  if (c) {
    const list = (await Promise.all(c.ids.map((id) => byId(id).catch(() => null)))).filter((e): e is Strong => !!e)
    return { en: c.en, greek: list.filter((e) => e.lang === 'G'), hebrew: list.filter((e) => e.lang === 'H'), curated: true }
  }
  // переклади з української статті Вікісловника
  const en: string[] = []
  const native: { G: string[]; H: string[] } = { G: [], H: [] }
  for (const t of entry?.translations ?? [])
    for (const it of t.items) {
      const ws = it.words.map((w) => w.replace(/\([^)]*\)/g, '').trim()).filter(Boolean)
      if (it.code === 'en') en.push(...ws.flatMap(glossWords))
      if (it.code === 'grc' || it.code === 'el') native.G.push(...ws)
      if (it.code === 'he' || it.code === 'hbo') native.H.push(...ws)
    }
  // глоси українського розділу англійського Вікісловника («віра» → faith, belief, creed)
  if (en.length < 2) {
    const w = await enWiki((entry?.title ?? word).toLowerCase(), ['Ukrainian']).catch(() => [])
    for (const p of w.filter((x) => !x.formOf)) for (const d of p.defs.slice(0, 4)) en.push(...glossWords(d.text))
  }
  const uniq = [...new Set(en.map((x) => x.toLowerCase()))].slice(0, 6)
  const pick = async (lang: 'G' | 'H') => {
    const out: Strong[] = []
    const add = (l: Strong[]) => l.forEach((e) => out.length < 4 && !out.some((x) => x.id === e.id) && out.push(e))
    for (const w of native[lang].slice(0, 3)) add((await searchStrong(w, lang).catch(() => [])).slice(0, 1))
    // кандидати — ті, що справді перекладаються англійським відповідником (окремий пункт у KJV або початок
    // визначення); вище ті, кому пасує більше відповідників і перший, найточніший з них
    const score = new Map<string, { e: Strong; s: number }>()
    const lex = await lexicon(lang)
    for (const [i, w] of uniq.entries()) {
      const byHead = lex.list.filter((e) => e.def.toLowerCase().includes(w) && e.def.replace(/^[\s,;]+/, '').toLowerCase().replace(/^(a|an|the|to)\s+/, '').split(/[^a-z' -]/)[0].trim() === w)
      for (const e of new Set([...(await byKjv(w, lang)), ...byHead])) {
        const head = byHead.includes(e)
        const c = score.get(e.id) ?? score.set(e.id, { e, s: uses(e) }).get(e.id)!
        c.s += 1 + (i === 0 ? 1.5 : 0) + (head ? 2 : 0)
      }
    }
    const ranked = [...score.values()].sort((a, b) => b.s - a.s)
    const top = ranked[0]?.s ?? 0
    add(ranked.filter((x) => x.s >= top / 2).map((x) => x.e))
    return out.slice(0, 3)
  }
  const [greek, hebrew] = await Promise.all([pick('G'), pick('H')])
  return { en: uniq, greek, hebrew, curated: false }
}
