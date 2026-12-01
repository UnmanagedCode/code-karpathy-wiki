# Set up the project wiki

Set up this project's `.wiki/`: durable codebase knowledge a reader can't quickly re-derive from the code or docs — gotchas, non-obvious decisions, glossary.

## 1. Ask where it lives

Ask the user with `AskUserQuestion`; don't choose for them. Put the tradeoff in the options:

- **In-tree (Recommended)** — `.wiki/` is committed: reviewed and merged like code, and present in every worktree. A wiki edit lands in the same diff as the change that taught it.
- **Out-of-tree** — `.wiki/` is untracked, excluded through `.git/info/exclude`, and lives in the main checkout. Every worktree sees that one live copy through a link. The repo carries no wiki, and an edit made in a worktree lands in that live copy immediately, never reviewed in a diff.

## 2a. In-tree

Create `.wiki/` in your checkout, seed it (step 3) and commit it.

## 2b. Out-of-tree

The main checkout is the first path `git worktree list` prints. The `code-conductor:worktree-hooks` skill's samples do the linking: invoke the skill and use them as written.

1. Add `/.wiki` to the exclude file `git rev-parse --git-path info/exclude` names, unless it is already there. It is the entry the skill's `create-link-from-parent` sample writes, needed now because that sample first runs at the next worktree creation.
2. Create `<main checkout>/.wiki/` as a real directory and seed it (step 3). Never `git add` it.
3. In your checkout, add the skill's `create-link-from-parent` sample ("Create: link other untracked or ignored files") to `.code-conductor/post-worktree-create.sh` with `LINKS=".wiki"`. If the hook already holds that sample, add `.wiki` to its `LINKS` instead.
4. Add the skill's `delete-unlink-links` sample ("Delete: detach links before removal") to `.code-conductor/pre-worktree-delete.sh`. It is required on Windows, where the link is a junction and a worktree delete would otherwise wipe the main checkout's wiki. Install it on every platform, because the committed create hook runs on any clone.
5. For both hooks: create the file, or append to it if it exists, and never overwrite it. A new hook file holds the sample as written. In a file that already has content, put the sample before any top-level `exit`, as its own subshell statement: `( cd "$CC_WORKTREE_PATH" || exit 1; <sample> )`, then `rc=$?; [ "$rc" -eq 0 ] || exit "$rc"`. The samples contain their own `exit`s, and earlier content may have left the cwd elsewhere. Commit both hooks together. A hook written in a worktree takes effect once merged.
6. The create hook runs only when a worktree is created, so an existing worktree has no link. Your own needs none. Where one is needed, run the create hook by hand from that worktree (argv in the skill's "How it runs"); on Windows, only after both hooks are in the main checkout.

## 3. Seed

- `index.md`, pointing at every page below.
- `overview.md`: where this project's facts already live (`README.md`, `docs/`, entry points), so the wiki doesn't restate them.
- A page for each real gotcha, decision or term you found reading the codebase — a few at most.
