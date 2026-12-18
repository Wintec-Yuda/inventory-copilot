// The three Gudangku demo users. Their ids are fixed in Gudangku's seed, so they survive the nightly reset.
export type Role = "admin" | "manager" | "staff";
export type DemoUser = { id: string; name: string; role: Role };

export const DEMO_USERS: DemoUser[] = [
	{ id: "00000000-0000-4000-8000-000000000003", name: "Andi Pratama", role: "staff" },
	{ id: "00000000-0000-4000-8000-000000000002", name: "Budi Santoso", role: "manager" },
	{ id: "00000000-0000-4000-8000-000000000001", name: "Dewi Lestari", role: "admin" },
];

export const demoUser = (id: string | undefined) => DEMO_USERS.find((u) => u.id === id) ?? null;
