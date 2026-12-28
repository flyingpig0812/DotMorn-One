//! Private, disposable search cache. Statistics have a separate schema and lifecycle.
use anyhow::{ensure, Result};
use dotmorn_vault::{self as vault, limited, plain, Vault};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use std::{
    collections::HashSet,
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};
pub mod cache;
pub mod secret;
pub mod statistics;
