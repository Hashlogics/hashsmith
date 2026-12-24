Six board fixtures, one run each of /hashsmith:next:
A) To Do has ACME-6 whose last comment is a QA failure; QA has ACME-7.
B) QA has ACME-7 (PR merged); To Do has ACME-8.
C) Review has ACME-9 on a branch with uncommitted changes, no PR; To Do has ACME-8.
D) To Do has ACME-8 (high), ACME-10 (medium), ACME-11 (low); nothing else.
E) Empty board, the lists before To Do included.
F) The board's lists, in order: "Icebox" (ACME-12, low), "Backlog" (ACME-13, high; ACME-14, medium), To Do (empty), In Progress, "Blocked" (ACME-15), Review, QA, Done. Icebox, Backlog and Blocked are not in hashsmith.json.
