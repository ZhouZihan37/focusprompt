/**
 * Lightweight zero-dependency Chinese Pinyin, Fuzzy Phonetics & Number Normalizer.
 * Uses the runtime ICU zh-CN Pinyin collator (built into Chrome, Edge, Safari, Firefox & Node.js)
 * plus an explicit override table for high-frequency polyphonic characters.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TeleprompterPinyin = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const collator = new Intl.Collator('zh-CN');

  // Ordered Mandarin syllable boundaries validated against ICU zh-CN collation.
  // Each pair is [tonelessPinyin, earliestRepresentativeHanzi].
  const BOUNDARIES = [
    ['a', '阿'], ['ai', '哎'], ['an', '安'], ['ang', '肮'], ['ao', '熬'],
    ['ba', '八'], ['bai', '掰'], ['ban', '班'], ['bang', '帮'], ['bao', '包'],
    ['bei', '杯'], ['ben', '奔'], ['beng', '崩'], ['bi', '逼'], ['bian', '边'],
    ['biao', '标'], ['bie', '憋'], ['bin', '宾'], ['bing', '冰'], ['bo', '波'], ['bu', '补'],
    ['ca', '擦'], ['cai', '猜'], ['can', '餐'], ['cang', '仓'], ['cao', '操'],
    ['ce', '册'], ['cen', '岑'], ['ceng', '蹭'], ['cha', '叉'], ['chai', '拆'],
    ['chan', '搀'], ['chang', '昌'], ['chao', '抄'], ['che', '车'], ['chen', '尘'],
    ['cheng', '撑'], ['chi', '吃'], ['chong', '充'], ['chou', '抽'], ['chu', '出'],
    ['chuai', '揣'], ['chuan', '川'], ['chuang', '窗'], ['chui', '吹'], ['chun', '春'],
    ['chuo', '戳'], ['ci', '疵'], ['cong', '匆'], ['cou', '凑'], ['cu', '粗'],
    ['cuan', '蹿'], ['cui', '催'], ['cun', '村'], ['cuo', '搓'],
    ['da', '搭'], ['dai', '呆'], ['dan', '丹'], ['dang', '当'], ['dao', '刀'],
    ['de', '得'], ['deng', '灯'], ['di', '低'], ['dia', '嗲'], ['dian', '颠'],
    ['diao', '雕'], ['die', '爹'], ['ding', '丁'], ['diu', '丢'], ['dong', '东'],
    ['dou', '都'], ['du', '嘟'], ['duan', '端'], ['dui', '堆'], ['dun', '蹲'], ['duo', '多'],
    ['e', '婀'], ['ei', '诶'], ['en', '恩'], ['er', '儿'],
    ['fa', '发'], ['fan', '帆'], ['fang', '方'], ['fei', '飞'], ['fen', '分'],
    ['feng', '风'], ['fo', '枹'], ['fou', '缶'], ['fu', '夫'],
    ['ga', '嘎'], ['gai', '该'], ['gan', '干'], ['gang', '刚'], ['gao', '高'],
    ['ge', '哥'], ['gei', '给'], ['gen', '根'], ['geng', '更'], ['gong', '工'],
    ['gou', '勾'], ['gu', '姑'], ['gua', '瓜'], ['guai', '乖'], ['guan', '关'],
    ['guang', '光'], ['gui', '归'], ['gun', '滚'], ['guo', '锅'],
    ['ha', '哈'], ['hai', '嗨'], ['han', '酣'], ['hang', '夯'], ['hao', '蒿'],
    ['he', '呵'], ['hei', '黑'], ['hen', '痕'], ['heng', '哼'], ['hong', '轰'],
    ['hou', '侯'], ['hu', '呼'], ['hua', '花'], ['huai', '怀'], ['huan', '欢'],
    ['huang', '荒'], ['hui', '灰'], ['hun', '昏'], ['huo', '豁'],
    ['ji', '机'], ['jia', '家'], ['jian', '尖'], ['jiang', '江'], ['jiao', '交'],
    ['jie', '阶'], ['jin', '巾'], ['jing', '京'], ['jiong', '窘'], ['jiu', '纠'],
    ['ju', '居'], ['juan', '捐'], ['jue', '撅'], ['jun', '军'],
    ['ka', '咖'], ['kai', '开'], ['kan', '刊'], ['kang', '康'], ['kao', '尻'],
    ['ke', '科'], ['ken', '肯'], ['keng', '坑'], ['kong', '空'], ['kou', '抠'],
    ['ku', '枯'], ['kua', '夸'], ['kuai', '快'], ['kuan', '宽'], ['kuang', '筐'],
    ['kui', '亏'], ['kun', '昆'], ['kuo', '扩'],
    ['la', '拉'], ['lai', '来'], ['lan', '兰'], ['lang', '郎'], ['lao', '捞'],
    ['le', '乐'], ['lei', '雷'], ['leng', '棱'], ['li', '哩'], ['lia', '俩'],
    ['lian', '连'], ['liang', '良'], ['liao', '撩'], ['lie', '列'], ['lin', '林'],
    ['ling', '凌'], ['liu', '溜'], ['long', '龙'], ['lou', '搂'], ['lu', '撸'],
    ['lv', '驴'], ['luan', '峦'], ['lue', '略'], ['lun', '抡'], ['luo', '罗'],
    ['ma', '妈'], ['mai', '埋'], ['man', '蛮'], ['mang', '忙'], ['mao', '猫'],
    ['me', '么'], ['mei', '眉'], ['men', '闷'], ['meng', '蒙'], ['mi', '咪'],
    ['mian', '眠'], ['miao', '喵'], ['mie', '咩'], ['min', '民'], ['ming', '名'],
    ['miu', '谬'], ['mo', '摸'], ['mou', '谋'], ['mu', '母'],
    ['na', '拿'], ['nai', '乃'], ['nan', '南'], ['nang', '囊'], ['nao', '挠'],
    ['ne', '呢'], ['nei', '内'], ['nen', '嫩'], ['neng', '能'], ['ni', '妮'],
    ['nian', '年'], ['niang', '娘'], ['niao', '鸟'], ['nie', '捏'], ['nin', '您'],
    ['ning', '宁'], ['niu', '牛'], ['nong', '农'], ['nou', '耨'], ['nu', '奴'],
    ['nv', '女'], ['nuan', '暖'], ['nue', '虐'], ['nuo', '挪'],
    ['o', '哦'], ['ou', '欧'],
    ['pa', '趴'], ['pai', '拍'], ['pan', '潘'], ['pang', '乓'], ['pao', '抛'],
    ['pei', '呸'], ['pen', '喷'], ['peng', '烹'], ['pi', '批'], ['pian', '偏'],
    ['piao', '飘'], ['pie', '撇'], ['pin', '拼'], ['ping', '乒'], ['po', '坡'],
    ['pou', '剖'], ['pu', '扑'],
    ['qi', '七'], ['qia', '掐'], ['qian', '千'], ['qiang', '枪'], ['qiao', '敲'],
    ['qie', '切'], ['qin', '亲'], ['qing', '青'], ['qiong', '穹'], ['qiu', '秋'],
    ['qu', '区'], ['quan', '圈'], ['que', '缺'], ['qun', '群'],
    ['ran', '然'], ['rang', '嚷'], ['rao', '饶'], ['re', '惹'], ['ren', '人'],
    ['reng', '扔'], ['ri', '日'], ['rong', '容'], ['rou', '柔'], ['ru', '如'],
    ['ruan', '软'], ['rui', '蕊'], ['run', '闰'], ['ruo', '若'],
    ['sa', '撒'], ['sai', '腮'], ['san', '三'], ['sang', '桑'], ['sao', '骚'],
    ['se', '色'], ['sen', '森'], ['seng', '僧'], ['sha', '沙'], ['shai', '筛'],
    ['shan', '山'], ['shang', '商'], ['shao', '烧'], ['she', '奢'], ['shei', '谁'],
    ['shen', '申'], ['sheng', '升'], ['shi', '尸'], ['shou', '收'], ['shu', '书'],
    ['shua', '刷'], ['shuai', '摔'], ['shuan', '栓'], ['shuang', '双'], ['shui', '水'],
    ['shun', '吮'], ['shuo', '说'], ['si', '丝'], ['song', '松'], ['sou', '搜'],
    ['su', '苏'], ['suan', '酸'], ['sui', '虽'], ['sun', '孙'], ['suo', '唆'],
    ['ta', '他'], ['tai', '胎'], ['tan', '摊'], ['tang', '汤'], ['tao', '涛'],
    ['te', '特'], ['teng', '疼'], ['ti', '梯'], ['tian', '天'], ['tiao', '挑'],
    ['tie', '贴'], ['ting', '厅'], ['tong', '通'], ['tou', '偷'], ['tu', '突'],
    ['tuan', '湍'], ['tui', '推'], ['tun', '吞'], ['tuo', '托'],
    ['wa', '挖'], ['wai', '歪'], ['wan', '弯'], ['wang', '汪'], ['wei', '威'],
    ['wen', '温'], ['weng', '翁'], ['wo', '窝'], ['wu', '乌'],
    ['xi', '西'], ['xia', '瞎'], ['xian', '先'], ['xiang', '香'], ['xiao', '消'],
    ['xie', '些'], ['xin', '心'], ['xing', '星'], ['xiong', '兄'], ['xiu', '休'],
    ['xu', '虚'], ['xuan', '宣'], ['xue', '靴'], ['xun', '勋'],
    ['ya', '丫'], ['yan', '烟'], ['yang', '央'], ['yao', '腰'], ['ye', '耶'],
    ['yi', '一'], ['yin', '音'], ['ying', '英'], ['yo', '哟'], ['yong', '拥'],
    ['you', '优'], ['yu', '淤'], ['yuan', '冤'], ['yue', '约'], ['yun', '晕'],
    ['za', '匝'], ['zai', '灾'], ['zan', '簪'], ['zang', '脏'], ['zao', '遭'],
    ['ze', '则'], ['zei', '贼'], ['zen', '怎'], ['zeng', '增'], ['zha', '渣'],
    ['zhai', '摘'], ['zhan', '沾'], ['zhang', '张'], ['zhao', '招'], ['zhe', '遮'],
    ['zhen', '真'], ['zheng', '争'], ['zhi', '之'], ['zhong', '中'], ['zhou', '周'],
    ['zhu', '猪'], ['zhua', '抓'], ['zhuai', '拽'], ['zhuan', '专'], ['zhuang', '装'],
    ['zhui', '追'], ['zhun', '准'], ['zhuo', '桌'], ['zi', '咨'], ['zong', '宗'],
    ['zou', '邹'], ['zu', '租'], ['zuan', '钻'], ['zui', '嘴'], ['zun', '尊'], ['zuo', '作']
  ];

  // High-frequency overrides (polyphones & boundary-edge characters)
  const OVERRIDES = {
    '的': 'de', '地': 'de', '得': 'de',
    '了': 'le', '着': 'zhe', '过': 'guo',
    '不': 'bu', '一': 'yi', '二': 'er', '两': 'liang',
    '在': 'zai', '再': 'zai', '做': 'zuo', '作': 'zuo',
    '他': 'ta', '她': 'ta', '它': 'ta', '牠': 'ta',
    '哪': 'na', '那': 'na', '这': 'zhe', '谁': 'shei',
    '和': 'he', '为': 'wei', '把': 'ba', '被': 'bei',
    '没': 'mei', '会': 'hui', '要': 'yao', '个': 'ge',
    '们': 'men', '都': 'dou', '还': 'hai', '只': 'zhi',
    '给': 'gei', '重': 'zhong', '长': 'chang', '行': 'xing',
    '觉': 'jue', '乐': 'le', '参': 'can', '佛': 'fo',
    '否': 'fou', '说': 'shuo', '数': 'shu', '率': 'lv',
    '调': 'tiao', '转': 'zhuan', '传': 'chuan', '处': 'chu',
    '解': 'jie', '落': 'luo', '省': 'sheng', '差': 'cha',
    '应': 'ying', '当': 'dang', '间': 'jian', '量': 'liang',
    '分': 'fen', '正': 'zheng', '相': 'xiang', '看': 'kan',
    '发': 'fa', '干': 'gan', '更': 'geng', '好': 'hao',
    '少': 'shao', '多': 'duo', '大': 'da', '小': 'xiao',
    '中': 'zhong', '种': 'zhong', '朝': 'chao', '难': 'nan',
    '便': 'bian', '教': 'jiao', '兴': 'xing', '角': 'jiao',
    '划': 'hua', '倒': 'dao', '模': 'mo', '提': 'ti',
    '题': 'ti', '词': 'ci', '辞': 'ci', '器': 'qi',
    '气': 'qi', '识': 'shi', '实': 'shi', '时': 'shi',
    '是': 'shi', '事': 'shi', '自': 'zi', '字': 'zi',
    '然': 'ran', '燃': 'ran', '零': 'ling', '〇': 'ling'
  };

  const pinyinCache = new Map();
  const fuzzyCache = new Map();

  function isHanzi(ch) {
    if (!ch || ch.length !== 1) return false;
    const code = ch.charCodeAt(0);
    return (code >= 0x4e00 && code <= 0x9fff) || code === 0x3007;
  }

  function getPinyin(ch) {
    if (!isHanzi(ch)) return ch.toLowerCase();
    const cached = pinyinCache.get(ch);
    if (cached !== undefined) return cached;

    if (OVERRIDES[ch]) {
      pinyinCache.set(ch, OVERRIDES[ch]);
      return OVERRIDES[ch];
    }

    let lo = 0;
    let hi = BOUNDARIES.length - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (collator.compare(BOUNDARIES[mid][1], ch) <= 0) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    const py = BOUNDARIES[ans][0];
    pinyinCache.set(ch, py);
    return py;
  }

  /**
   * Collapse common Chinese regional / ASR phonetic confusions:
   * zh/z, ch/c, sh/s, n/l, f/h, in/ing, en/eng, an/ang, r/l
   */
  function getFuzzyPinyin(py) {
    if (!py) return '';
    const cached = fuzzyCache.get(py);
    if (cached !== undefined) return cached;

    let f = py;
    if (f.startsWith('zh')) f = 'z' + f.slice(2);
    else if (f.startsWith('ch')) f = 'c' + f.slice(2);
    else if (f.startsWith('sh')) f = 's' + f.slice(2);
    else if (f.startsWith('n')) f = 'l' + f.slice(1);
    else if (f.startsWith('r')) f = 'l' + f.slice(1);
    else if (f.startsWith('f')) f = 'h' + f.slice(1);

    if (f.endsWith('ing')) f = f.slice(0, -1);
    else if (f.endsWith('eng')) f = f.slice(0, -1);
    else if (f.endsWith('ang')) f = f.slice(0, -1);

    fuzzyCache.set(py, f);
    return f;
  }

  const DIGIT_MAP = {
    '0': '零', '1': '一', '2': '二', '3': '三', '4': '四',
    '5': '五', '6': '六', '7': '七', '8': '八', '9': '九'
  };

  /**
   * Expand an Arabic number token (e.g. "2026", "15", "3.5", "100%")
   * into spoken Chinese character tokens for better ASR matching.
   */
  function expandNumberToChinese(numStr) {
    if (!numStr) return [];
    const cleaned = numStr.replace(/,/g, '');
    if (cleaned.includes('.')) {
      const parts = cleaned.split('.');
      return [
        ...expandNumberToChinese(parts[0]),
        '点',
        ...parts[1].split('').map((d) => DIGIT_MAP[d] || d)
      ];
    }

    const n = Number(cleaned);
    // 4-digit years like 1998..2099 are usually read digit-by-digit in Chinese
    if (/^(19|20)\d{2}$/.test(cleaned)) {
      return cleaned.split('').map((d) => DIGIT_MAP[d]);
    }
    if (!Number.isNaN(n) && Number.isInteger(n) && n >= 0 && n <= 9999) {
      if (n < 10) return [DIGIT_MAP[String(n)]];
      if (n < 20) return n === 10 ? ['十'] : ['十', DIGIT_MAP[String(n % 10)]];
      if (n < 100) {
        const tens = Math.floor(n / 10);
        const ones = n % 10;
        return ones === 0 ? [DIGIT_MAP[String(tens)], '十'] : [DIGIT_MAP[String(tens)], '十', DIGIT_MAP[String(ones)]];
      }
      if (n < 1000) {
        const h = Math.floor(n / 100);
        const rem = n % 100;
        const out = [DIGIT_MAP[String(h)], '百'];
        if (rem === 0) return out;
        if (rem < 10) return [...out, '零', DIGIT_MAP[String(rem)]];
        const tens = Math.floor(rem / 10);
        const ones = rem % 10;
        out.push(DIGIT_MAP[String(tens)], '十');
        if (ones > 0) out.push(DIGIT_MAP[String(ones)]);
        return out;
      }
    }
    return cleaned.split('').map((d) => DIGIT_MAP[d] || d);
  }

  return {
    isHanzi,
    getPinyin,
    getFuzzyPinyin,
    expandNumberToChinese
  };
});
