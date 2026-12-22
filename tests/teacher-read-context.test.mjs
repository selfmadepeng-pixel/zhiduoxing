import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveTeacherReadContext} from '../server/teacher-class-scope.mjs';
import {createTeachingRunWorkspace} from '../server/teaching-run-workspace.mjs';

const teacher = {id: 1, class_name: 'A', managed_classes: ['A','B']};
const pool = {async execute(sql, params) {
  if (sql.includes('learning_teaching_runs')) return [[{id: params[1], class_id: 2, class_name: 'B'}]];
  return [[{id: params[0], name: 'B'}]];
}};
test('stable class ID resolves selected run independently of default class', async () => {
  const result = await resolveTeacherReadContext(pool, teacher, new URLSearchParams('classId=2&runId=9'));
  assert.equal(result.class_name, 'B'); assert.equal(result.selectedClassId, 2); assert.equal(result.selectedTeachingRunId, 9);
});
test('mismatched class or run never falls back', async () => {
  await assert.rejects(resolveTeacherReadContext(pool, teacher, new URLSearchParams('class=A&classId=2')), {status:400});
  await assert.rejects(resolveTeacherReadContext(pool, teacher, new URLSearchParams('class=A&runId=9')), {status:403});
  await assert.rejects(resolveTeacherReadContext({async execute(){return [[]];}}, teacher, new URLSearchParams('classId=2')), {status:403});
});
test('invalid identifiers fail before querying', async () => {
  const noQuery = {async execute(){assert.fail('must not query');}};
  for (const params of ['runId=', 'runId=0', 'classId=-1', 'runId=1.5'])
    await assert.rejects(resolveTeacherReadContext(noQuery, teacher, new URLSearchParams(params)), {status:400});
});
test('workspace lists history but selects current by default and explicit history on demand', async () => {
  const runs = [{id:8,status:'completed',run_code:'R8'}, {id:7,status:'archived',run_code:'R7'}];
  const db = {async execute(sql) {
    if(sql.includes('SELECT tc.id'))return [[{id:2,name:'B'}]];
    if(sql.includes('SELECT tr.*'))return [runs];
    return [[]];
  }};
  const workspace=createTeachingRunWorkspace(db);
  const current=await workspace.getTeacherRunWorkspace({...teacher,class_name:'B',selectedClassId:2});
  assert.equal(current.currentRun.id,8);assert.equal(current.runs.length,2);
  const history=await workspace.getTeacherRunWorkspace({...teacher,class_name:'B',selectedTeachingRunId:7});
  assert.equal(history.currentRun.status,'archived');
  await assert.rejects(workspace.getTeacherRunWorkspace({...teacher,class_name:'B',selectedTeachingRunId:99}),{status:404});
});
