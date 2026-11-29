// Mirrors the C# record api/Connectors/ClusterConnector.cs → NodeSummary.
// Keep the two in sync by hand: TypeScript can't check what the API really sends.
export type NodeSummary = {
	name: string;
	status: 'Ready' | 'NotReady' | 'Unknown';
	cpuCores: number;
	cpuUsedCores: number | null;
	memoryBytes: number;
	memoryUsedBytes: number | null;
	statusMessage: string | null; // why the node isn't Ready; null when it is
	lastHeartbeat: string | null; // ISO 8601 timestamp (JSON has no date type)
	roles: string[]; // e.g. ["control-plane", "master"]; empty for workers
};
