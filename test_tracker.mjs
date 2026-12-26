import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Pinyin = require('./pinyin.js');
const { parseScript, VoiceTracker } = require('./tracker.js');

console.log('--- 1. Testing Pinyin & Fuzzy Phonetics ---');
assert.equal(Pinyin.getPinyin('提'), Pinyin.getPinyin('题'), '提 and 题 should share pinyin');
assert.equal(Pinyin.getPinyin('词'), Pinyin.getPinyin('辞'), '词 and 辞 should share pinyin');
assert.equal(Pinyin.getPinyin('器'), Pinyin.getPinyin('气'), '器 and 气 should share pinyin');
assert.equal(Pinyin.getPinyin('的'), Pinyin.getPinyin('地'), '的 and 地 should share pinyin');
assert.equal(Pinyin.getPinyin('地'), Pinyin.getPinyin('得'), '地 and 得 should share pinyin');
assert.equal(Pinyin.getPinyin('在'), Pinyin.getPinyin('再'), '在 and 再 should share pinyin');
assert.equal(Pinyin.getPinyin('自'), Pinyin.getPinyin('字'), '自 and 字 should share pinyin');
assert.equal(Pinyin.getPinyin('然'), Pinyin.getPinyin('燃'), '然 and 燃 should share pinyin');
assert.equal(Pinyin.getFuzzyPinyin(Pinyin.getPinyin('知')), Pinyin.getFuzzyPinyin(Pinyin.getPinyin('资')), 'zh/z fuzzy match');
assert.equal(Pinyin.getFuzzyPinyin(Pinyin.getPinyin('明')), Pinyin.getFuzzyPinyin(Pinyin.getPinyin('民')), 'ing/in fuzzy match');
console.log('✓ Pinyin & fuzzy phonetics passed');

console.log('--- 2. Testing Incremental Reading + Homophones + Fillers ---');
const sampleScript =
  '大家好，欢迎来到今天的分享。今天我想给大家介绍一个非常实用的提词器工具。' +
  '2026年我们使用AI来辅助录制视频，只要你对着镜头自然地读出来，它就会实时识别你的声音，' +
  '确保你只看着同一个点就能流畅自然地表达。';

const tracker = new VoiceTracker(sampleScript);
const totalTokens = tracker.script.matchTokens.length;
assert.ok(totalTokens > 70, `Expected >70 match tokens, got ${totalTokens}`);
assert.ok(tracker.script.phrases.length >= 6, `Expected >=6 phrases, got ${tracker.script.phrases.length}`);

// Step-by-step incremental interim ASR updates
let r = tracker.updateTranscript('大家');
assert.equal(r.cursor, 2, 'Should advance to 2 after 大家');

r = tracker.updateTranscript('大家好欢迎来到');
assert.equal(r.cursor, 7, 'Should advance to 7 after 大家好欢迎来到');

// Homophone errors + filler words + skipped char
r = tracker.updateTranscript('大家好欢迎来到今天的分享今天我想嗯给大家介绍非常使用的题词气工具');
const afterToolIdx = tracker.script.matchTokens.findIndex((t) => t.raw === '具') + 1;
assert.equal(r.cursor, afterToolIdx, `Expected cursor at ${afterToolIdx} (after 工具), got ${r.cursor}`);
console.log(`✓ Incremental + homophone + filler alignment passed (cursor=${r.cursor})`);

console.log('--- 3. Testing Off-Script Ad-Lib Freeze ---');
const frozenCursor = tracker.cursor;
r = tracker.updateTranscript('大家好欢迎来到今天的分享今天我想给大家介绍非常使用的题词气工具哎呀等一下我喝口水嗓子有点哑');
assert.equal(r.cursor, frozenCursor, 'Cursor must stay frozen during off-script ad-lib');
console.log('✓ Off-script ad-lib freeze passed');

console.log('--- 4. Testing Year Number + Mixed English Alignment ---');
tracker.onSessionBoundary();
r = tracker.updateTranscript('二零二六年我们使用ai来辅助录制视频');
const afterVideoIdx = tracker.script.matchTokens.findIndex((t) => t.raw === '频') + 1;
assert.equal(r.cursor, afterVideoIdx, `Expected cursor at ${afterVideoIdx} (after 视频), got ${r.cursor}`);
console.log(`✓ Year number (2026 -> 二零二六) + English (AI -> ai) passed (cursor=${r.cursor})`);

console.log('--- 5. Testing Intentional Sentence Skip ---');
// Skip "只要你对着镜头自然地读出来，它就会实时识别你的声音，" and jump straight to "确保你只看着同一个点"
r = tracker.updateTranscript('二零二六年我们使用ai来辅助录制视频确保你只看着同一个点');
const afterPointIdx = tracker.script.matchTokens.findIndex((t) => t.raw === '点') + 1;
assert.equal(r.cursor, afterPointIdx, `Expected cursor at ${afterPointIdx} (after 点), got ${r.cursor}`);
console.log(`✓ Intentional sentence skip recovery passed (cursor=${r.cursor})`);

console.log('--- 6. Testing Finish to End ---');
r = tracker.updateTranscript('确保你只看着同一个点就能流畅自然地表达');
assert.equal(r.finished, true, 'Should mark script as finished');
assert.equal(r.cursor, totalTokens, 'Cursor should reach totalTokens');
console.log('✓ End-of-script completion passed');

console.log('--- 7. Testing False-Jump Resistance on Repeated Common Words ---');
const repeatScript =
  '我们的目标是让录制变得简单。这里有很多细节需要慢慢打磨。首先准备灯光，其次调整麦克风。最后我们的目标就实现了。';
const t2 = new VoiceTracker(repeatScript);
const r1 = t2.updateTranscript('我们的目标');
assert.equal(r1.cursor, 5, 'Should lock onto first 我们的目标 (cursor 5), NOT jump to final 我们的目标');
console.log('✓ Repeated-phrase false-jump resistance passed');

console.log('--- 8. Testing English Script Alignment ---');
const enScript = 'Hello everyone, welcome to this teleprompter demo. Just look straight at the camera lens and speak naturally.';
const t3 = new VoiceTracker(enScript);
const re1 = t3.updateTranscript('hello everyone welcome to this teleprompter demo');
assert.equal(re1.cursor, 7, 'Should match 7 English words');
const re2 = t3.updateTranscript('hello everyone welcome to this teleprompter demo just look straight at the camera lense and speak naturaly');
assert.equal(re2.finished, true, 'Should tolerate minor English ASR typos (lense/naturaly) and finish');
console.log('✓ English script + fuzzy spelling alignment passed');

console.log('--- 9. Testing Inline Stage Cue Tags ([翻PPT], 【微笑】) Auto-Skip ---');
const cueScript = '[微笑] 老师好，欢迎观看我的期末作业。[翻PPT] 接下来看实验结果。【停顿2秒】 谢谢大家。';
const t4 = new VoiceTracker(cueScript);
const cueTokens = t4.script.displayTokens.filter((t) => t.type === 'cue');
assert.equal(cueTokens.length, 3, 'Should detect 3 visual stage cue tags');
assert.ok(cueTokens.every((t) => t.matchStart === -1), 'Cue tags must not enter matchTokens');
const rc1 = t4.updateTranscript('老师好欢迎观看我的期末作业接下来看实验结果谢谢大家');
assert.equal(rc1.finished, true, 'Voice alignment must smoothly skip over all bracketed stage cues and finish');
console.log('✓ Inline stage cue auto-skip passed');

console.log('\nALL TESTS PASSED! 🎉');
