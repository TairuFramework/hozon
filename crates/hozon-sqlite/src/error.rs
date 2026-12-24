use crate::AdmissionID;
use std::fmt;

#[derive(Debug)]
pub enum Error {
    Closed,
    InvalidTransaction,
    SyncReadTransaction,
    SyncReadBusy,
    JobPanic,
    JobEndedTransaction,
    InvalidInput(String),
    AlreadyOpen,
    AdmissionExpired {
        admission_id: AdmissionID,
        caller_label: Option<String>,
        holder_label: Option<String>,
    },
    SQLite(rusqlite::Error),
    IO(std::io::Error),
    WorkerStopped,
}
pub type Result<T> = std::result::Result<T, Error>;
impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::SyncReadTransaction => write!(
                f,
                "calling-thread reads do not support transactions; use execute_async"
            ),
            Self::SyncReadBusy => write!(f, "calling-thread reader is leased; use execute_async"),
            Self::Closed => write!(f, "database is closed"),
            Self::JobPanic => write!(f, "transaction job panicked"),
            Self::JobEndedTransaction => write!(f, "job ended the active transaction"),
            Self::InvalidTransaction => write!(f, "transaction is not active"),
            Self::InvalidInput(message) => write!(f, "invalid input: {message}"),
            Self::AlreadyOpen => write!(f, "database file already has a writer"),
            Self::AdmissionExpired {
                admission_id,
                caller_label,
                holder_label,
            } => write!(
                f,
                "admission {admission_id} expired; caller stack: {caller_label:?}; holder stack: {holder_label:?}"
            ),
            Self::SQLite(error) => write!(f, "SQLite: {error}"),
            Self::IO(error) => write!(f, "IO: {error}"),
            Self::WorkerStopped => write!(f, "database worker stopped"),
        }
    }
}
impl std::error::Error for Error {}
impl From<rusqlite::Error> for Error {
    fn from(value: rusqlite::Error) -> Self {
        Self::SQLite(value)
    }
}
impl From<std::io::Error> for Error {
    fn from(value: std::io::Error) -> Self {
        Self::IO(value)
    }
}

const SQLITE_BUSY: i32 = 5;
const SQLITE_LOCKED: i32 = 6;
const SQLITE_BUSY_SNAPSHOT: i32 = 517;

fn sqlite_prefix(error: &rusqlite::Error) -> &'static str {
    match error.sqlite_extended_error_code() {
        Some(SQLITE_BUSY_SNAPSHOT) => "HOZON_TRANSACTION_CONFLICT",
        Some(code) if matches!(code & 0xff, SQLITE_BUSY | SQLITE_LOCKED) => "HOZON_DATABASE_BUSY",
        _ => "HOZON_SQLITE",
    }
}

pub const PANIC_PREFIX: &str = "HOZON_PANIC";
pub const ERROR_PREFIXES: &[&str] = &[
    "HOZON_ADMISSION_EXPIRED",
    "HOZON_ALREADY_OPEN",
    "HOZON_CLOSED",
    "HOZON_DATABASE_BUSY",
    "HOZON_INVALID_INPUT",
    "HOZON_INVALID_TRANSACTION",
    "HOZON_IO",
    "HOZON_JOB_ENDED_TRANSACTION",
    "HOZON_JOB_PANIC",
    PANIC_PREFIX,
    "HOZON_SQLITE",
    "HOZON_SYNC_READ_BUSY",
    "HOZON_SYNC_READ_TRANSACTION",
    "HOZON_TRANSACTION_CONFLICT",
    "HOZON_WORKER_STOPPED",
];

impl Error {
    pub fn prefix(&self) -> &'static str {
        match self {
            Self::SyncReadBusy => "HOZON_SYNC_READ_BUSY",
            Self::SyncReadTransaction => "HOZON_SYNC_READ_TRANSACTION",
            Self::Closed => "HOZON_CLOSED",
            Self::JobPanic => "HOZON_JOB_PANIC",
            Self::JobEndedTransaction => "HOZON_JOB_ENDED_TRANSACTION",
            Self::InvalidTransaction => "HOZON_INVALID_TRANSACTION",
            Self::InvalidInput(_) => "HOZON_INVALID_INPUT",
            Self::AlreadyOpen => "HOZON_ALREADY_OPEN",
            Self::AdmissionExpired { .. } => "HOZON_ADMISSION_EXPIRED",
            Self::SQLite(error) => sqlite_prefix(error),
            Self::IO(_) => "HOZON_IO",
            Self::WorkerStopped => "HOZON_WORKER_STOPPED",
        }
    }
}

#[cfg(test)]
fn sqlite_failure(code: i32) -> Error {
    Error::SQLite(rusqlite::Error::SqliteFailure(
        rusqlite::ffi::Error::new(code),
        None,
    ))
}

#[test]
fn sqlite_result_codes_choose_the_prefix() {
    for code in [5, 261, 773, 6, 262] {
        assert_eq!(sqlite_failure(code).prefix(), "HOZON_DATABASE_BUSY");
    }
    assert_eq!(sqlite_failure(517).prefix(), "HOZON_TRANSACTION_CONFLICT");
    for code in [1, 8, 10, 19, 2067] {
        assert_eq!(sqlite_failure(code).prefix(), "HOZON_SQLITE");
    }
}

#[test]
fn native_error_prefixes() {
    let cases = [
        (Error::SyncReadBusy, "HOZON_SYNC_READ_BUSY"),
        (Error::SyncReadTransaction, "HOZON_SYNC_READ_TRANSACTION"),
        (Error::Closed, "HOZON_CLOSED"),
        (Error::JobPanic, "HOZON_JOB_PANIC"),
        (Error::JobEndedTransaction, "HOZON_JOB_ENDED_TRANSACTION"),
        (Error::InvalidTransaction, "HOZON_INVALID_TRANSACTION"),
        (Error::InvalidInput("bad".into()), "HOZON_INVALID_INPUT"),
        (Error::AlreadyOpen, "HOZON_ALREADY_OPEN"),
        (
            Error::AdmissionExpired {
                admission_id: 1,
                caller_label: None,
                holder_label: None,
            },
            "HOZON_ADMISSION_EXPIRED",
        ),
        (Error::IO(std::io::Error::other("io")), "HOZON_IO"),
        (Error::WorkerStopped, "HOZON_WORKER_STOPPED"),
        (Error::SQLite(rusqlite::Error::InvalidQuery), "HOZON_SQLITE"),
        (sqlite_failure(5), "HOZON_DATABASE_BUSY"),
        (sqlite_failure(517), "HOZON_TRANSACTION_CONFLICT"),
    ];
    let mut prefixes = vec![PANIC_PREFIX];
    for (error, expected) in cases {
        assert_eq!(error.prefix(), expected);
        prefixes.push(error.prefix());
    }
    prefixes.sort_unstable();
    assert_eq!(prefixes, ERROR_PREFIXES);
    let json = include_str!("../error-prefixes.json");
    let expected = ERROR_PREFIXES
        .iter()
        .map(|prefix| format!("{prefix:?}"))
        .collect::<Vec<_>>()
        .join(",");
    assert_eq!(
        json.split_whitespace().collect::<String>(),
        format!("[{expected}]")
    );
}
