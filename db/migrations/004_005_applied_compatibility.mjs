// These migrations were applied by the previous repository layout. They are
// retained as immutable history so the new P0 migrations can continue at v6
// without rewriting or deleting the existing teaching-run data.
export const legacyTeachingRunsMigration = {
  version: 4,
  name: "teaching_runs",
  checksum: "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1",
  async up() {},
};

export const legacyTeachingInstanceClosureMigration = {
  version: 5,
  name: "teaching_instance_closure",
  checksum: "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1",
  async up() {},
};
