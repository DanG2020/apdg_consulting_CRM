// These IDs match the existing studio_members rows in lib/demo-seed.sql.
export const demoTeammates = [
  { key: "colby", userId: "33333333-3333-4333-8333-333333333333", name: "Colby Lumsden" },
  { key: "adam", userId: "11111111-1111-4111-8111-111111111111", name: "Adam Papoushek" },
  { key: "daniel", userId: "22222222-2222-4222-8222-222222222222", name: "Daniel Gonzalez" },
] as const;

export function findDemoTeammate(key: unknown) {
  return demoTeammates.find(teammate => teammate.key === key);
}
