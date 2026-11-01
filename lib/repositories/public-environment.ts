// Environment columns that may reach a client. The password hashes and their version counters never do.
// Every relation that carries an environment selects these columns, so a response cannot pick up a hash.
export const publicEnvironment = {
  id: true,
  festivalId: true,
  name: true,
  startDate: true,
  endDate: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;
