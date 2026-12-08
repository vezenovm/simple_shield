//! Helpers for the tests: full merkle trees built with a given node hash.

/// Returns every level of the tree over `leaves`: nodes[d][i] is node i at height d.
pub(crate) fn tree_levels<let W: u32, let D: u32>(
    leaves: [Field; W],
    hasher: fn(Field, Field) -> Field,
) -> [[Field; W]; D + 1] {
    let mut nodes = [leaves; D + 1];
    let mut width = W;
    for d in 1..D + 1 {
        width /= 2;
        for i in 0..width {
            nodes[d][i] = hasher(nodes[d - 1][2 * i], nodes[d - 1][2 * i + 1]);
        }
    }
    nodes
}

/// The sibling path of leaf `leaf_index` in a tree returned by `tree_levels`.
pub(crate) fn sibling_path<let W: u32, let D: u32>(
    nodes: [[Field; W]; D + 1],
    leaf_index: u32,
) -> [Field; D] {
    let mut path = [0; D];
    let mut idx = leaf_index;
    for d in 0..D {
        path[d] = nodes[d][idx ^ 1];
        idx /= 2;
    }
    path
}
