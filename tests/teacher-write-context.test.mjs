import test from 'node:test';
import assert from 'node:assert/strict';
import {requireTeacherWriteContext} from '../server/teacher-class-scope.mjs';
const teacher={id:1,class_name:'B',managed_classes:['B'],selectedTeachingRunId:8};
const db = status => ({async execute(){return [[{id:8,class_name:'B',status}]];}});
test('historical or paused context rejects ordinary writes', async () => {
  for(const status of ['completed','archived','paused'])
    await assert.rejects(requireTeacherWriteContext(db(status),teacher,'/api/teacher/postclass/publish'),{status:409});
});
test('only valid lifecycle exception remains writable', async () => {
  await requireTeacherWriteContext(db('completed'),teacher,'/api/teacher/teaching-runs/8/actions/archive');
  await requireTeacherWriteContext(db('paused'),teacher,'/api/teacher/teaching-runs/8/actions/resume');
  await assert.rejects(requireTeacherWriteContext(db('archived'),teacher,'/api/teacher/teaching-runs/8/actions/resume'),{status:409});
  await assert.rejects(requireTeacherWriteContext(db('inclass_active'),teacher,'/api/teacher/teaching-runs/99/actions/complete'),{status:409});
});
