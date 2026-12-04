use crate::{AdmissionID, QueryResult, TxID, Value, completion::Completion};
use std::time::{Duration, Instant};

pub trait Clock: Send + Sync {
    fn now(&self) -> Duration;
}

pub struct MonotonicClock(Instant);
impl Default for MonotonicClock {
    fn default() -> Self {
        Self(Instant::now())
    }
}
impl Clock for MonotonicClock {
    fn now(&self) -> Duration {
        self.0.elapsed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Admission {
    pub admission_id: AdmissionID,
    pub tx_id: TxID,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Stats {
    pub pending_admissions: usize,
    pub admission_warnings: u64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum WritePriority {
    #[default]
    High,
    Low,
}

pub(crate) struct Pending {
    pub priority: WritePriority,
    pub id: AdmissionID,
    pub started: Duration,
    pub timeout: Duration,
    pub label: Option<String>,
    pub warned: bool,
    pub reply: AdmissionWork,
}
pub(crate) struct Holder {
    pub admission: Admission,
    pub label: Option<String>,
}

pub(crate) enum AdmissionWork {
    Begin(Completion<Admission>),
    Execute {
        sql: String,
        params: Vec<Value>,
        reply: Completion<QueryResult>,
    },
}
impl AdmissionWork {
    pub fn fail(self, error: crate::Error) {
        match self {
            Self::Begin(reply) => reply.complete(Err(error)),
            Self::Execute { reply, .. } => reply.complete(Err(error)),
        }
    }
    pub fn fail_async(self, error: crate::Error) {
        crate::completion::dispatch(Box::new(move || self.fail(error)));
    }
}
