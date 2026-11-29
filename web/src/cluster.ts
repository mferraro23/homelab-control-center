import { type NodeSummary } from './types/NodeSummary'

// Facts about the whole cluster, derived from the node list. Both layouts use them.

// Alphabetical, so rows never jump around between refreshes. Kubernetes already
// returns nodes sorted, but the UI shouldn't depend on that.
export function byName(nodes: NodeSummary[]): NodeSummary[] {
  return [...nodes].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

export function readyCount(nodes: NodeSummary[]): number {
  return nodes.filter((node) => node.status === 'Ready').length
}

// Total used / total capacity across nodes that reported usage. Nodes without
// metrics are left out of both sides, so a missing node doesn't drag the % down.
export function clusterUsage(
  nodes: NodeSummary[],
  used: (n: NodeSummary) => number | null,
  total: (n: NodeSummary) => number,
): number | null {
  const reporting = nodes.filter((node) => used(node) !== null)
  const capacity = reporting.reduce((sum, node) => sum + total(node), 0)
  if (capacity === 0) return null
  return (reporting.reduce((sum, node) => sum + (used(node) ?? 0), 0) / capacity) * 100
}

export const cpuUsed = (n: NodeSummary) => n.cpuUsedCores
export const cpuTotal = (n: NodeSummary) => n.cpuCores
export const memoryUsed = (n: NodeSummary) => n.memoryUsedBytes
export const memoryTotal = (n: NodeSummary) => n.memoryBytes

// Roles as shown in the UI. k3s labels the server both "control-plane" and the
// legacy "master"; showing both would be noise.
export function displayRoles(node: NodeSummary): string[] {
  const roles = node.roles.includes('control-plane')
    ? node.roles.filter((role) => role !== 'master')
    : node.roles
  return roles.map((role) => role.replace(/-/g, ' '))
}

export function statusLabel(node: NodeSummary): string {
  return node.status === 'Ready' ? 'Ready' : node.status === 'NotReady' ? 'Not ready' : 'Not reporting'
}
