/* Node tests for 62-sheets-funcs.js (extended formula function library). */
import { readFileSync } from 'fs';

const SRC = new URL('../src/', import.meta.url).pathname;

// ---- DOM stubs sufficient for module top-levels ----
const measureCtxStub = {
  font: '',
  measureText: s => ({ width: String(s).length * 6 }),
  fillStyle: '#000000',
};
global.document = {
  createElement: () => ({
    getContext: () => measureCtxStub,
    toDataURL: () => 'data:image/png;base64,',
    width: 0, height: 0,
  }),
  createElementNS: () => ({ setAttribute() {}, innerHTML: '', style: {} }),
  addEventListener() {},
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  documentElement: { outerHTML: '' },
  body: { append() {} },
};
global.window = { addEventListener() {} };
try { global.navigator = {}; } catch (e) { /* node >=21 exposes a getter-only navigator */ }
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.requestAnimationFrame = () => {};
global.Image = class { set src(v) { this.onerror && this.onerror(); } };

const load = f => (0, eval)(readFileSync(SRC + f, 'utf8'));
load('20-core.js');
const Zen = global.Zen = window.Zen;
load('60-sheets.js');
load('62-sheets-funcs.js');

let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.error('FAIL:', name); } };
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; console.error('FAIL:', name, '→ got', JSON.stringify(a), 'want', JSON.stringify(b)); } };
const approx = (name, got, want, tol = 1e-6) => {
  if (typeof got === 'number' && Math.abs(got - want) <= tol) pass++;
  else { fail++; console.error('FAIL:', name, '→ got', JSON.stringify(got), 'want ~', want); }
};

function sheetDoc(cells, extra) {
  return { sheets: [{ name: 'Sheet1', rows: 30, cols: 12, cells }, ...(extra ? [{ name: 'Data', rows: 20, cols: 10, cells: extra }] : [])] };
}
function ev(cells, key, extra) {
  return Zen.evalSheetDoc(sheetDoc(cells, extra)).get('0:' + key);
}
const F = Zen.SheetFn.funcs;

/* Shared grid:
   A1:A5 = 10..50   B1:B5 = a,b,a,b,a   C1:C5 = 1..5   D1:D4 = 2,TRUE,x,4
   E1:E5 = 2,4,5,4,5   F1:F3 = 9,5,1   G1:G6 = 3,7,7,19,24,88   A7:C8 = a,b,c / 1,2,3 */
const G = {
  '0,0': { v: '10' }, '1,0': { v: '20' }, '2,0': { v: '30' }, '3,0': { v: '40' }, '4,0': { v: '50' },
  '0,1': { v: 'a' }, '1,1': { v: 'b' }, '2,1': { v: 'a' }, '3,1': { v: 'b' }, '4,1': { v: 'a' },
  '0,2': { v: '1' }, '1,2': { v: '2' }, '2,2': { v: '3' }, '3,2': { v: '4' }, '4,2': { v: '5' },
  '0,3': { v: '2' }, '1,3': { v: 'TRUE' }, '2,3': { v: 'x' }, '3,3': { v: '4' },
  '0,4': { v: '2' }, '1,4': { v: '4' }, '2,4': { v: '5' }, '3,4': { v: '4' }, '4,4': { v: '5' },
  '0,5': { v: '9' }, '1,5': { v: '5' }, '2,5': { v: '1' },
  '0,6': { v: '3' }, '1,6': { v: '7' }, '2,6': { v: '7' }, '3,6': { v: '19' }, '4,6': { v: '24' }, '5,6': { v: '88' },
  '6,0': { v: 'a' }, '6,1': { v: 'b' }, '6,2': { v: 'c' }, '7,0': { v: '1' }, '7,1': { v: '2' }, '7,2': { v: '3' },
};
const evG = f => ev({ ...G, '0,9': { v: f } }, '0,9');

// ================= math =================
eq('SUMPRODUCT', evG('=SUMPRODUCT(A1:A3,C1:C3)'), 140);
eq('SUMPRODUCT dims mismatch', F.SUMPRODUCT([{ cells: [[1, 2]] }, { cells: [[1]] }]), { err: '#VALUE!' });
eq('SUMSQ', evG('=SUMSQ(1,2,3)'), 14);
eq('SUMSQ range', evG('=SUMSQ(A1:A2)'), 500);
eq('PRODUCT', evG('=PRODUCT(2,3,4)'), 24);
eq('QUOTIENT', evG('=QUOTIENT(10,3)'), 3);
eq('QUOTIENT neg', evG('=QUOTIENT(-10,3)'), -3);
eq('QUOTIENT /0', evG('=QUOTIENT(5,0)'), { err: '#DIV/0!' });
eq('CEILING', evG('=CEILING(2.31,0.25)'), 2.5);
eq('CEILING neg sig', evG('=CEILING(-2.5,-2)'), -4);
eq('CEILING sign clash', evG('=CEILING(2.5,-2)'), { err: '#NUM!' });
eq('FLOOR', evG('=FLOOR(2.31,0.25)'), 2.25);
eq('FLOOR sig 0', evG('=FLOOR(2.5,0)'), { err: '#DIV/0!' });
eq('INT neg', evG('=INT(-1.5)'), -2);
eq('INT pos', evG('=INT(3.7)'), 3);
eq('TRUNC neg', evG('=TRUNC(-1.5)'), -1);
eq('TRUNC digits', evG('=TRUNC(3.14159,2)'), 3.14);
eq('SIGN', evG('=SIGN(-3)'), -1);
eq('SIGN zero', evG('=SIGN(0)'), 0);
approx('EXP', evG('=EXP(1)'), Math.E);
approx('LN', evG('=LN(EXP(2))'), 2);
eq('LN domain', evG('=LN(0)'), { err: '#NUM!' });
eq('LOG base', evG('=LOG(8,2)'), 3);
eq('LOG default 10', evG('=LOG(100)'), 2);
eq('LOG10', evG('=LOG10(1000)'), 3);
approx('PI', evG('=PI()'), Math.PI);
const rnd = evG('=RAND()');
t('RAND in [0,1)', typeof rnd === 'number' && rnd >= 0 && rnd < 1);
eq('RANDBETWEEN degenerate', evG('=RANDBETWEEN(5,5)'), 5);
const rb = evG('=RANDBETWEEN(1,10)');
t('RANDBETWEEN bounds', Number.isInteger(rb) && rb >= 1 && rb <= 10);
eq('RANDBETWEEN inverted', evG('=RANDBETWEEN(10,1)'), { err: '#NUM!' });
eq('GCD', evG('=GCD(12,18,24)'), 6);
eq('GCD negative', evG('=GCD(-4,2)'), { err: '#NUM!' });
eq('LCM', evG('=LCM(4,6)'), 12);
eq('LCM zero', evG('=LCM(0,5)'), 0);
eq('ROUNDUP', evG('=ROUNDUP(3.14159,3)'), 3.142);
eq('ROUNDUP float trap', evG('=ROUNDUP(1.1,1)'), 1.1);
eq('ROUNDUP neg', evG('=ROUNDUP(-3.2,0)'), -4);
eq('ROUNDDOWN', evG('=ROUNDDOWN(3.99,0)'), 3);
eq('ROUNDDOWN neg', evG('=ROUNDDOWN(-3.99,0)'), -3);
eq('MROUND', evG('=MROUND(10,3)'), 9);
eq('MROUND frac', evG('=MROUND(1.3,0.2)'), 1.4);
eq('MROUND sign clash', evG('=MROUND(5,-2)'), { err: '#NUM!' });
approx('SIN', evG('=SIN(PI()/2)'), 1);
approx('COS', evG('=COS(0)'), 1);
approx('TAN 45deg', evG('=TAN(RADIANS(45))'), 1);
approx('ASIN', evG('=ASIN(1)'), Math.PI / 2);
eq('ACOS domain', evG('=ACOS(2)'), { err: '#NUM!' });
approx('ATAN', evG('=ATAN(1)'), Math.PI / 4);
approx('ATAN2', evG('=ATAN2(1,1)'), Math.PI / 4);
eq('ATAN2 origin', evG('=ATAN2(0,0)'), { err: '#DIV/0!' });
approx('DEGREES', evG('=DEGREES(PI())'), 180);
approx('RADIANS', evG('=RADIANS(180)'), Math.PI);

// ================= criteria families =================
eq('SUMIFS one crit', evG('=SUMIFS(A1:A5,B1:B5,"a")'), 90);
eq('SUMIFS two crit', evG('=SUMIFS(A1:A5,B1:B5,"a",C1:C5,">2")'), 80);
eq('SUMIFS bad pair', evG('=SUMIFS(A1:A5,B1:B5)'), { err: '#VALUE!' });
eq('COUNTIFS', evG('=COUNTIFS(B1:B5,"a",C1:C5,">1")'), 2);
eq('COUNTIFS single', evG('=COUNTIFS(C1:C5,"<>3")'), 4);
eq('AVERAGEIF', evG('=AVERAGEIF(C1:C5,">2")'), 4);
eq('AVERAGEIF with range', evG('=AVERAGEIF(B1:B5,"a",A1:A5)'), 30);
eq('AVERAGEIF no match', evG('=AVERAGEIF(B1:B5,"z",A1:A5)'), { err: '#DIV/0!' });
eq('AVERAGEIFS', evG('=AVERAGEIFS(A1:A5,B1:B5,"b")'), 30);
eq('MAXIFS', evG('=MAXIFS(A1:A5,B1:B5,"a")'), 50);
eq('MAXIFS no match -> 0', evG('=MAXIFS(A1:A5,B1:B5,"z")'), 0);
eq('MINIFS', evG('=MINIFS(A1:A5,B1:B5,"b")'), 20);
eq('SUBTOTAL sum', evG('=SUBTOTAL(9,A1:A5)'), 150);
eq('SUBTOTAL avg 101', evG('=SUBTOTAL(101,A1:A5)'), 30);
eq('SUBTOTAL bad code', evG('=SUBTOTAL(99,A1:A5)'), { err: '#VALUE!' });

// ================= statistical =================
eq('MEDIAN odd', evG('=MEDIAN(1,2,3)'), 2);
eq('MEDIAN even', evG('=MEDIAN(1,3,8,10)'), 5.5);
eq('MEDIAN empty', F.MEDIAN([{ cells: [['x']] }]), { err: '#NUM!' });
eq('MODE', evG('=MODE(1,2,2,3)'), 2);
eq('MODE none', evG('=MODE(C1:C5)'), { err: '#N/A' });
approx('STDEV', evG('=STDEV(G1:G6)'), 32.054120900, 1e-8);
approx('STDEVP', evG('=STDEVP(G1:G6)'), 29.261275130, 1e-8);
approx('VAR', evG('=VAR(G1:G6)'), 1027.466666667, 1e-8);
approx('VARP', evG('=VARP(G1:G6)'), 856.222222222, 1e-8);
eq('STDEV needs 2', evG('=STDEV(5)'), { err: '#DIV/0!' });
eq('LARGE', evG('=LARGE(A1:A5,2)'), 40);
eq('LARGE k=0', evG('=LARGE(A1:A5,0)'), { err: '#NUM!' });
eq('SMALL', evG('=SMALL(A1:A5,2)'), 20);
eq('SMALL k too big', evG('=SMALL(A1:A5,9)'), { err: '#NUM!' });
eq('RANK desc', evG('=RANK(40,A1:A5)'), 2);
eq('RANK asc', evG('=RANK(40,A1:A5,1)'), 4);
eq('RANK missing', evG('=RANK(99,A1:A5)'), { err: '#N/A' });
approx('PERCENTILE', evG('=PERCENTILE(C1:C4,0.3)'), 1.9);
eq('PERCENTILE domain', evG('=PERCENTILE(C1:C5,1.5)'), { err: '#NUM!' });
approx('QUARTILE', F.QUARTILE([{ cells: [[1], [2], [4], [7]] }, 1]), 1.75);
approx('CORREL', evG('=CORREL(C1:C5,E1:E5)'), 0.774596669, 1e-8);
eq('CORREL mismatch', evG('=CORREL(C1:C5,E1:E4)'), { err: '#N/A' });
eq('COUNTBLANK', evG('=COUNTBLANK(D1:D5)'), 1);
eq('AVERAGEA', evG('=AVERAGEA(D1:D4)'), 1.75);
eq('AVERAGEA empty', evG('=AVERAGEA(D5:D6)'), { err: '#DIV/0!' });

// ================= text =================
eq('TEXT #,##0.00', evG('=TEXT(1234.5,"#,##0.00")'), '1,234.50');
eq('TEXT currency', evG('=TEXT(1234.5,"$#,##0.00")'), '$1,234.50');
eq('TEXT negative', evG('=TEXT(-1234.6,"#,##0")'), '-1,235');
eq('TEXT percent', evG('=TEXT(0.256,"0.0%")'), '25.6%');
eq('TEXT percent int', evG('=TEXT(0.256,"0%")'), '26%');
eq('TEXT date iso', evG('=TEXT("2026-08-05","yyyy-mm-dd")'), '2026-08-05');
eq('TEXT date serial', evG('=TEXT(46239,"yyyy-mm-dd")'), '2026-08-05');
eq('TEXT date long', evG('=TEXT("2026-08-05","mmm d, yyyy")'), 'Aug 5, 2026');
eq('TEXT date dmy', evG('=TEXT("2026-08-05","dd/mm/yyyy")'), '05/08/2026');
eq('VALUE plain', evG('=VALUE("42")'), 42);
eq('VALUE currency', evG('=VALUE("$1,234.50")'), 1234.5);
eq('VALUE percent', evG('=VALUE("50%")'), 0.5);
eq('VALUE date -> serial', evG('=VALUE("2026-08-05")'), 46239);
eq('VALUE bad', evG('=VALUE("abc")'), { err: '#VALUE!' });
eq('FIND', evG('=FIND("b","abcb")'), 2);
eq('FIND from', evG('=FIND("b","abcb",3)'), 4);
eq('FIND case-sensitive', evG('=FIND("B","abc")'), { err: '#VALUE!' });
eq('SEARCH case-insensitive', evG('=SEARCH("B","abc")'), 2);
eq('SEARCH wildcard', evG('=SEARCH("c*e","abcdef")'), 3);
eq('SEARCH missing', evG('=SEARCH("z","abc")'), { err: '#VALUE!' });
eq('SUBSTITUTE all', evG('=SUBSTITUTE("aaa","a","b")'), 'bbb');
eq('SUBSTITUTE nth', evG('=SUBSTITUTE("aaa","a","b",2)'), 'aba');
eq('SUBSTITUTE empty old', evG('=SUBSTITUTE("abc","","x")'), 'abc');
eq('REPLACE', evG('=REPLACE("abcdef",2,3,"XY")'), 'aXYef');
eq('REPT', evG('=REPT("ab",3)'), 'ababab');
eq('REPT negative', evG('=REPT("a",-1)'), { err: '#VALUE!' });
eq('PROPER', evG('=PROPER("hello world")'), 'Hello World');
eq('EXACT same', evG('=EXACT("a","a")'), true);
eq('EXACT case', evG('=EXACT("a","A")'), false);
eq('TEXTJOIN skip empty', evG('=TEXTJOIN(",",TRUE,"a","","b")'), 'a,b');
eq('TEXTJOIN keep empty', evG('=TEXTJOIN(",",FALSE,"a","","b")'), 'a,,b');
eq('SPLIT row', F.SPLIT(['a,b,c', ',']), { cells: [['a', 'b', 'c']] });
eq('SPLIT numbers', F.SPLIT(['1,2', ',']), { cells: [[1, 2]] });
eq('SPLIT each-char delims', F.SPLIT(['a;b,c', ';,']), { cells: [['a', 'b', 'c']] });
eq('SPLIT keep empty', F.SPLIT(['a,,b', ',', true, false]), { cells: [['a', '', 'b']] });
eq('SPLIT top-left via formula', evG('=SPLIT("x;y",";")'), 'x');
eq('CHAR', evG('=CHAR(65)'), 'A');
eq('CHAR out of range', evG('=CHAR(0)'), { err: '#VALUE!' });
eq('CODE', evG('=CODE("A")'), 65);
eq('UNICHAR', evG('=UNICHAR(960)'), 'π');
eq('UNICODE', evG('=UNICODE("π")'), 960);
eq('CLEAN', evG('=CLEAN(CHAR(7)&"ab")'), 'ab');
eq('T text', evG('=T("x")'), 'x');
eq('T number', evG('=T(5)'), '');
eq('NUMBERVALUE eu', evG('=NUMBERVALUE("1.234,56",",",".")'), 1234.56);
eq('NUMBERVALUE pct', evG('=NUMBERVALUE("3.5%")'), 0.035);
eq('NUMBERVALUE bad', evG('=NUMBERVALUE("x")'), { err: '#VALUE!' });

// ================= date/time =================
eq('DATE', evG('=DATE(2026,8,5)'), '2026-08-05');
eq('DATE rollover', evG('=DATE(2026,13,1)'), '2027-01-01');
eq('DATE 2-digit year', evG('=DATE(26,1,1)'), '1926-01-01');
approx('TIME', evG('=TIME(18,30,0)'), 0.7708333333, 1e-9);
eq('TIME negative', evG('=TIME(-1,0,0)'), { err: '#NUM!' });
eq('YEAR iso', evG('=YEAR("2026-08-05")'), 2026);
eq('YEAR serial', evG('=YEAR(46239)'), 2026);
eq('MONTH', evG('=MONTH("2026-08-05")'), 8);
eq('DAY', evG('=DAY("2026-08-05")'), 5);
eq('YEAR bad', evG('=YEAR("notadate")'), { err: '#VALUE!' });
eq('HOUR datetime', evG('=HOUR("2026-08-05 18:30")'), 18);
eq('HOUR fraction', evG('=HOUR(0.7708333333)'), 18);
eq('MINUTE', evG('=MINUTE("18:30:45")'), 30);
eq('SECOND', evG('=SECOND("18:30:45")'), 45);
eq('WEEKDAY default', evG('=WEEKDAY("2026-08-05")'), 4); // Wednesday
eq('WEEKDAY type2', evG('=WEEKDAY("2026-08-05",2)'), 3);
eq('WEEKDAY type3', evG('=WEEKDAY("2026-08-05",3)'), 2);
eq('WEEKNUM', evG('=WEEKNUM("2026-01-04")'), 2);
eq('WEEKNUM jan1', evG('=WEEKNUM("2026-01-01")'), 1);
eq('EOMONTH', evG('=EOMONTH("2026-01-15",1)'), '2026-02-28');
eq('EOMONTH same month', evG('=EOMONTH("2026-01-31",0)'), '2026-01-31');
eq('EDATE clamp', evG('=EDATE("2026-01-31",1)'), '2026-02-28');
eq('EDATE back', evG('=EDATE("2026-08-05",-2)'), '2026-06-05');
eq('DATEDIF Y', evG('=DATEDIF("2025-01-15","2026-03-20","Y")'), 1);
eq('DATEDIF M', evG('=DATEDIF("2025-01-15","2026-03-20","M")'), 14);
eq('DATEDIF D', evG('=DATEDIF("2025-01-15","2026-03-20","D")'), 429);
eq('DATEDIF YM', evG('=DATEDIF("2025-01-15","2026-03-20","YM")'), 2);
eq('DATEDIF MD', evG('=DATEDIF("2025-01-15","2026-03-20","MD")'), 5);
eq('DATEDIF YD', evG('=DATEDIF("2025-01-15","2026-03-20","YD")'), 64);
eq('DATEDIF reversed', evG('=DATEDIF("2026-03-20","2025-01-15","D")'), { err: '#NUM!' });
eq('DAYS', evG('=DAYS("2026-03-20","2025-01-15")'), 429);
eq('NETWORKDAYS', evG('=NETWORKDAYS("2026-08-03","2026-08-09")'), 5);
eq('NETWORKDAYS holiday', evG('=NETWORKDAYS("2026-08-03","2026-08-09","2026-08-05")'), 4);
eq('WORKDAY fwd', evG('=WORKDAY("2026-08-07",3)'), '2026-08-12');
eq('WORKDAY back', evG('=WORKDAY("2026-08-10",-1)'), '2026-08-07');
eq('DATEVALUE', evG('=DATEVALUE("2026-08-05")'), 46239);
approx('TIMEVALUE', evG('=TIMEVALUE("18:30")'), 0.7708333333, 1e-9);

// ================= lookup / reference =================
eq('INDEX 2d', evG('=INDEX(A1:C5,2,3)'), 2);
eq('INDEX single row', evG('=INDEX(A7:C7,2)'), 'b');
eq('INDEX oob', evG('=INDEX(A1:C5,9,1)'), { err: '#REF!' });
eq('MATCH exact', evG('=MATCH("b",B1:B5,0)'), 2);
eq('MATCH exact missing', evG('=MATCH("z",B1:B5,0)'), { err: '#N/A' });
eq('MATCH approx asc', evG('=MATCH(4.5,C1:C5,1)'), 4);
eq('MATCH approx below', evG('=MATCH(0,C1:C5,1)'), { err: '#N/A' });
eq('MATCH approx desc', evG('=MATCH(6,F1:F3,-1)'), 1);
eq('XLOOKUP exact', evG('=XLOOKUP(30,A1:A5,C1:C5)'), 3);
eq('XLOOKUP not found', evG('=XLOOKUP(99,A1:A5,C1:C5)'), { err: '#N/A' });
eq('XLOOKUP fallback', evG('=XLOOKUP(99,A1:A5,C1:C5,"none")'), 'none');
eq('XLOOKUP next smaller', evG('=XLOOKUP(35,A1:A5,C1:C5,"",-1)'), 3);
eq('XLOOKUP next larger', evG('=XLOOKUP(35,A1:A5,C1:C5,"",1)'), 4);
eq('HLOOKUP exact', evG('=HLOOKUP("b",A7:C8,2,FALSE)'), 2);
eq('HLOOKUP approx', evG('=HLOOKUP(2.5,A8:C8,1)'), 2);
eq('HLOOKUP missing', evG('=HLOOKUP("z",A7:C8,2,FALSE)'), { err: '#N/A' });
eq('CHOOSE', evG('=CHOOSE(2,"x","y","z")'), 'y');
eq('CHOOSE oob', evG('=CHOOSE(5,"x","y")'), { err: '#VALUE!' });
eq('CHOOSE lazy skips error', F.CHOOSE([2, { err: '#DIV/0!' }, 'ok']), 'ok');
const g33 = { cells: [[1, 2, 3], [4, 5, 6], [7, 8, 9]] };
eq('OFFSET scalar', F.OFFSET([g33, 1, 1]), 5);
eq('OFFSET block', F.OFFSET([g33, 1, 1, 2, 2]), { cells: [[5, 6], [8, 9]] });
eq('OFFSET oob', F.OFFSET([g33, 3, 0]), { err: '#REF!' });
eq('TRANSPOSE', F.TRANSPOSE([{ cells: [[1, 2], [3, 4]] }]), { cells: [[1, 3], [2, 4]] });
eq('TRANSPOSE top-left via formula', evG('=TRANSPOSE(A1:B2)'), 10);
eq('UNIQUE', F.UNIQUE([{ cells: [[1], [2], [1]] }]), { cells: [[1], [2]] });
eq('SORT asc', F.SORT([{ cells: [[3, 'c'], [1, 'a'], [2, 'b']] }]), { cells: [[1, 'a'], [2, 'b'], [3, 'c']] });
eq('SORT desc', F.SORT([{ cells: [[3, 'c'], [1, 'a'], [2, 'b']] }, 1, false]), { cells: [[3, 'c'], [2, 'b'], [1, 'a']] });
eq('SORT bad col', F.SORT([g33, 9]), { err: '#VALUE!' });
eq('FILTER rows', F.FILTER([{ cells: [[1, 'x'], [2, 'y'], [3, 'z']] }, { cells: [[true], [false], [true]] }]), { cells: [[1, 'x'], [3, 'z']] });
eq('FILTER none', F.FILTER([{ cells: [[1], [2]] }, { cells: [[false], [false]] }]), { err: '#N/A' });
eq('FILTER size mismatch', F.FILTER([{ cells: [[1], [2]] }, { cells: [[true], [true], [true]] }]), { err: '#VALUE!' });
eq('ROW relative', F.ROW([{ cells: [[0], [0], [0]] }]), { cells: [[1], [2], [3]] });
eq('ROW no arg', F.ROW([]), { err: '#VALUE!' });
eq('COLUMN relative', F.COLUMN([{ cells: [[0, 0]] }]), { cells: [[1, 2]] });
eq('ROWS', evG('=ROWS(A1:A5)'), 5);
eq('COLUMNS', evG('=COLUMNS(A1:C1)'), 3);
eq('ARRAYFORMULA passthrough', evG('=ARRAYFORMULA(SUM(A1:A3))'), 60);
eq('FLATTEN', F.FLATTEN([{ cells: [[1, 2]] }, 3]), { cells: [[1], [2], [3]] });

// ================= logical / info =================
eq('IFS', evG('=IFS(1>2,1,2>1,2)'), 2);
eq('IFS no match', evG('=IFS(1>2,1)'), { err: '#N/A' });
eq('IFS odd args', evG('=IFS(1>2,1,2>1)'), { err: '#VALUE!' });
eq('IFS lazy error in cond', F.IFS([{ err: '#DIV/0!' }, 1]), { err: '#DIV/0!' });
eq('SWITCH match', evG('=SWITCH(2,1,"one",2,"two","other")'), 'two');
eq('SWITCH default', evG('=SWITCH(9,1,"one","other")'), 'other');
eq('SWITCH no default', evG('=SWITCH(9,1,"one")'), { err: '#N/A' });
eq('XOR odd', evG('=XOR(TRUE,FALSE)'), true);
eq('XOR even', evG('=XOR(TRUE,FALSE,TRUE)'), false);
eq('IFNA catches NA', F.IFNA([{ err: '#N/A' }, 'fallback']), 'fallback');
eq('IFNA passes other errors', F.IFNA([{ err: '#DIV/0!' }, 'x']), { err: '#DIV/0!' });
eq('IFNA value', F.IFNA([5, 'x']), 5);
eq('ISERROR err', F.ISERROR([{ err: '#DIV/0!' }]), true);
eq('ISERROR value via formula', evG('=ISERROR(5)'), false);
eq('ISERR non-NA', F.ISERR([{ err: '#DIV/0!' }]), true);
eq('ISERR NA', F.ISERR([{ err: '#N/A' }]), false);
eq('ISNA', F.ISNA([{ err: '#N/A' }]), true);
eq('ISNA other', F.ISNA([{ err: '#VALUE!' }]), false);
eq('ISBLANK empty cell', evG('=ISBLANK(A20)'), true);
eq('ISBLANK value', evG('=ISBLANK("x")'), false);
eq('ISNUMBER yes', evG('=ISNUMBER(1)'), true);
eq('ISNUMBER text', evG('=ISNUMBER("1")'), false);
eq('ISTEXT yes', evG('=ISTEXT("a")'), true);
eq('ISTEXT number', evG('=ISTEXT(1)'), false);
eq('ISLOGICAL', evG('=ISLOGICAL(TRUE)'), true);
eq('ISEVEN', evG('=ISEVEN(4)'), true);
eq('ISEVEN odd', evG('=ISEVEN(3)'), false);
eq('ISODD neg', evG('=ISODD(-3)'), true);
eq('NA()', evG('=NA()'), { err: '#N/A' });
eq('N of TRUE', evG('=N(TRUE)'), 1);
eq('N of text', evG('=N("x")'), 0);
eq('N of number', evG('=N(5)'), 5);
eq('TRUE() direct', F.TRUE([]), true);
eq('FALSE() direct', F.FALSE([]), false);
t('SheetLazyFuncs exported', Array.isArray(Zen.SheetLazyFuncs) &&
  ['IFNA', 'ISERROR', 'ISERR', 'ISNA', 'ISBLANK', 'ISNUMBER', 'ISTEXT', 'ISLOGICAL', 'IFS', 'SWITCH', 'CHOOSE']
    .every(n => Zen.SheetLazyFuncs.includes(n)));

// ================= financial =================
// Reference values verified by cash-flow simulation + bisection in python3 (independent of
// the closed forms used in the module); they match Excel's documented examples.
approx('PMT', evG('=PMT(0.08/12,10,10000)'), -1037.032089359, 1e-6);
approx('PMT mortgage', evG('=PMT(0.05/12,360,300000)'), -1610.464869036, 1e-6);
eq('PMT zero rate', evG('=PMT(0,10,1000)'), -100);
eq('PMT zero nper', evG('=PMT(0.05,0,1000)'), { err: '#NUM!' });
approx('FV', evG('=FV(0.06/12,10,-200,-500,1)'), 2581.403374060, 1e-6);
approx('PV', evG('=PV(0.08/12,240,500)'), -59777.145851188, 1e-6);
approx('NPER', evG('=NPER(0.01,-100,-1000,10000,1)'), 59.673865674, 1e-6);
eq('NPER impossible', evG('=NPER(0.01,0,1000,10000)'), { err: '#NUM!' }); // both pv and fv positive, no payments
approx('RATE', evG('=RATE(48,-200,8000)'), 0.007701472, 1e-6);
eq('RATE no convergence', evG('=RATE(2,100,100)'), { err: '#NUM!' });
approx('NPV', evG('=NPV(0.1,-10000,3000,4200,6800)'), 1188.443412335, 1e-6);
eq('NPV rate <= -1', evG('=NPV(-1,100)'), { err: '#NUM!' });
const irrCells = { '0,0': { v: '-70000' }, '1,0': { v: '12000' }, '2,0': { v: '15000' }, '3,0': { v: '18000' }, '4,0': { v: '21000' }, '5,0': { v: '26000' }, '0,1': { v: '=IRR(A1:A6)' } };
approx('IRR', ev(irrCells, '0,1'), 0.086630948, 1e-6);
eq('IRR all positive', F.IRR([{ cells: [[10], [20]] }]), { err: '#NUM!' });

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
