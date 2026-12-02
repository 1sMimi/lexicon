import {expect,it} from 'vitest';
import {deferRecall,emptyDraft,finishTask,nextRecall,shuffledRank} from './study-session';

it('interleaves recall, preserves a failed first answer, and drains at session end',()=>{
  let draft=deferRecall(emptyDraft(),{id:'a'},3);
  expect(nextRecall(draft,true)).toBeUndefined();
  for(const id of ['b','c','d']) draft=finishTask(draft,id);
  expect(nextRecall(draft,true)?.id).toBe('a');
  draft=deferRecall(draft,{id:'a',firstCorrect:false},2);
  expect(nextRecall(draft,true)).toBeUndefined();
  expect(nextRecall(JSON.parse(JSON.stringify(draft)),false)).toMatchObject({id:'a',firstCorrect:false});
  expect(nextRecall(finishTask(draft,'a'),false)).toBeUndefined();
});

it('keeps the same shuffled order for surviving words after reloading a draft',()=>{
  const ids = ['abate','benevolent','candid','deliberate','emerge','frugal'];
  const draft = {...emptyDraft(),shuffleSeed:12345};
  const order = (words: string[], seed: number) => [...words].sort((a,b) => shuffledRank(a,seed)-shuffledRank(b,seed));
  const shuffled = order(ids,draft.shuffleSeed);
  expect(shuffled).not.toEqual(ids);
  expect(order(ids,54321)).not.toEqual(shuffled);
  const restored = JSON.parse(JSON.stringify(draft)) as typeof draft;
  expect(order(ids.filter(id => id !== shuffled[0]),restored.shuffleSeed)).toEqual(shuffled.slice(1));
});
