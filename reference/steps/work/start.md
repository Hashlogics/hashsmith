## Start: update the board

The plan's yes covers these; do them and say so in one line.
1. From `get_task`'s current tags: if `ai_tag` is missing, `update_task` with
   `tags: [...current, ai_tag]` (it replaces all tags; never drop the existing ones).
2. `move_task` to `lists.in_progress`.
3. `comment_on_task`: "Plan (Hashsmith)", then the assessment with one line per check, then the
   plan, as plain text (`reference/ticket-template.md` rules).

Pass `task_code`, never `task_id`: the scope hook lets this project's own tickets through without a
prompt only by their code.

Blocked later on: offer to comment the blocker on the ticket; it stays In Progress.
