use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, SqlitePool};
use thiserror::Error;
use ts_rs::TS;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum GateKind {
    Auto,
    HumanApproval,
    Command,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Stage {
    pub key: String,
    pub label: String,
    pub gate: GateKind,
    pub agent_role: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct FlowTemplate {
    pub key: String,
    pub version: u32,
    pub stages: Vec<Stage>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct FlowTemplatesConfig {
    pub templates: Vec<FlowTemplate>,
}

impl Default for FlowTemplatesConfig {
    fn default() -> Self {
        Self {
            templates: vec![FlowTemplate {
                key: "feature".to_string(),
                version: 1,
                stages: vec![
                    stage("intake", "Intake", GateKind::Auto, None),
                    stage(
                        "brainstorm",
                        "Brainstorm",
                        GateKind::Auto,
                        Some("brainstormer"),
                    ),
                    stage("plan", "Plan", GateKind::Auto, Some("planner")),
                    stage(
                        "plan_review",
                        "Plan Review",
                        GateKind::HumanApproval,
                        Some("reviewer"),
                    ),
                    stage("implement", "Implement", GateKind::Auto, Some("builder")),
                    stage("test", "Test", GateKind::Command, None),
                    stage(
                        "code_review",
                        "Code Review",
                        GateKind::Auto,
                        Some("reviewer"),
                    ),
                    stage(
                        "ready_to_merge",
                        "Ready to Merge",
                        GateKind::HumanApproval,
                        None,
                    ),
                ],
            }],
        }
    }
}

fn stage(key: &str, label: &str, gate: GateKind, agent_role: Option<&str>) -> Stage {
    Stage {
        key: key.to_string(),
        label: label.to_string(),
        gate,
        agent_role: agent_role.map(str::to_string),
    }
}

#[derive(Debug, Clone)]
pub struct FlowTemplateRegistry {
    templates: HashMap<(String, u32), FlowTemplate>,
}

impl FlowTemplateRegistry {
    pub fn new(config: FlowTemplatesConfig) -> Result<Self, PipelineError> {
        let mut templates = HashMap::new();
        for template in config.templates {
            validate_template(&template)?;
            let identifier = (template.key.clone(), template.version);
            if templates.insert(identifier, template).is_some() {
                return Err(PipelineError::InvalidTemplate(
                    "duplicate flow key and version".to_string(),
                ));
            }
        }
        Ok(Self { templates })
    }

    pub fn get(&self, key: &str, version: Option<u32>) -> Option<&FlowTemplate> {
        match version {
            Some(version) => self.templates.get(&(key.to_string(), version)),
            None => self
                .templates
                .iter()
                .filter(|((template_key, _), _)| template_key == key)
                .max_by_key(|((_, template_version), _)| template_version)
                .map(|(_, template)| template),
        }
    }

    /// Snapshot every registered template as a [`FlowTemplatesConfig`], sorted
    /// deterministically by `(key, version)`. Used by the local board to render
    /// the canonical stage columns even before any task has a flow assigned.
    pub fn to_config(&self) -> FlowTemplatesConfig {
        let mut templates: Vec<FlowTemplate> = self.templates.values().cloned().collect();
        templates.sort_by(|a, b| a.key.cmp(&b.key).then(a.version.cmp(&b.version)));
        FlowTemplatesConfig { templates }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum GateResultStatus {
    Blocked,
    Approved,
    Passed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct GateResult {
    pub status: GateResultStatus,
    pub evaluated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct TaskPipelineState {
    pub task_id: Uuid,
    pub flow_key: String,
    pub flow_version: u32,
    pub current_stage_index: usize,
    pub stages: Vec<Stage>,
    pub gate_results: BTreeMap<String, GateResult>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum TransitionStatus {
    Advanced,
    Blocked,
    Complete,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct TransitionResult {
    pub status: TransitionStatus,
    pub previous_stage: String,
    pub current_stage: String,
}

#[derive(Debug, Error)]
pub enum PipelineError {
    #[error("invalid flow template: {0}")]
    InvalidTemplate(String),
    #[error("pipeline has no current stage")]
    NoCurrentStage,
    #[error("stage '{0}' is not the current stage")]
    StageNotCurrent(String),
    #[error("stage '{0}' does not use a human approval gate")]
    NotHumanApproval(String),
    #[error("failed to serialize pipeline state: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

pub fn assign_flow(
    task_id: Uuid,
    template: &FlowTemplate,
) -> Result<TaskPipelineState, PipelineError> {
    validate_template(template)?;
    let now = Utc::now();
    Ok(TaskPipelineState {
        task_id,
        flow_key: template.key.clone(),
        flow_version: template.version,
        current_stage_index: 0,
        stages: template.stages.clone(),
        gate_results: BTreeMap::new(),
        created_at: now,
        updated_at: now,
    })
}

pub fn current_stage(pipeline: &TaskPipelineState) -> Result<&Stage, PipelineError> {
    pipeline
        .stages
        .get(pipeline.current_stage_index)
        .ok_or(PipelineError::NoCurrentStage)
}

pub fn attempt_transition(
    pipeline: &mut TaskPipelineState,
) -> Result<TransitionResult, PipelineError> {
    let stage = current_stage(pipeline)?.clone();
    let now = Utc::now();
    let gate_passed = match stage.gate {
        GateKind::Auto | GateKind::Command => true,
        GateKind::HumanApproval => pipeline
            .gate_results
            .get(&stage.key)
            .is_some_and(|result| result.status == GateResultStatus::Approved),
    };

    if !gate_passed {
        pipeline.gate_results.insert(
            stage.key.clone(),
            GateResult {
                status: GateResultStatus::Blocked,
                evaluated_at: now,
            },
        );
        pipeline.updated_at = now;
        return Ok(TransitionResult {
            status: TransitionStatus::Blocked,
            previous_stage: stage.key.clone(),
            current_stage: stage.key,
        });
    }

    pipeline.gate_results.insert(
        stage.key.clone(),
        GateResult {
            status: GateResultStatus::Passed,
            evaluated_at: now,
        },
    );
    pipeline.updated_at = now;

    if pipeline.current_stage_index + 1 == pipeline.stages.len() {
        return Ok(TransitionResult {
            status: TransitionStatus::Complete,
            previous_stage: stage.key.clone(),
            current_stage: stage.key,
        });
    }

    pipeline.current_stage_index += 1;
    Ok(TransitionResult {
        status: TransitionStatus::Advanced,
        previous_stage: stage.key,
        current_stage: current_stage(pipeline)?.key.clone(),
    })
}

pub fn approve_gate(
    pipeline: &mut TaskPipelineState,
    stage_key: &str,
) -> Result<(), PipelineError> {
    let stage = current_stage(pipeline)?;
    if stage.key != stage_key {
        return Err(PipelineError::StageNotCurrent(stage_key.to_string()));
    }
    if stage.gate != GateKind::HumanApproval {
        return Err(PipelineError::NotHumanApproval(stage_key.to_string()));
    }

    let now = Utc::now();
    pipeline.gate_results.insert(
        stage_key.to_string(),
        GateResult {
            status: GateResultStatus::Approved,
            evaluated_at: now,
        },
    );
    pipeline.updated_at = now;
    Ok(())
}

fn validate_template(template: &FlowTemplate) -> Result<(), PipelineError> {
    if template.key.trim().is_empty() {
        return Err(PipelineError::InvalidTemplate(
            "flow key cannot be empty".to_string(),
        ));
    }
    if template.version == 0 {
        return Err(PipelineError::InvalidTemplate(
            "flow version must be greater than zero".to_string(),
        ));
    }
    if template.stages.is_empty() {
        return Err(PipelineError::InvalidTemplate(
            "flow must contain at least one stage".to_string(),
        ));
    }
    let mut stage_keys = HashSet::new();
    for stage in &template.stages {
        if stage.key.trim().is_empty() || !stage_keys.insert(stage.key.as_str()) {
            return Err(PipelineError::InvalidTemplate(
                "stage keys must be non-empty and unique".to_string(),
            ));
        }
    }
    Ok(())
}

#[derive(Debug, FromRow)]
struct TaskPipelineRow {
    task_id: Uuid,
    flow_key: String,
    flow_version: i64,
    current_stage_index: i64,
    flow_template: String,
    gate_results: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl TaskPipelineState {
    pub async fn find_by_task_id(
        pool: &SqlitePool,
        task_id: Uuid,
    ) -> Result<Option<Self>, PipelineError> {
        let row = sqlx::query_as::<_, TaskPipelineRow>(
            r#"SELECT task_id, flow_key, flow_version, current_stage_index,
                      flow_template, gate_results, created_at, updated_at
               FROM task_pipelines
               WHERE task_id = ?"#,
        )
        .bind(task_id)
        .fetch_optional(pool)
        .await?;

        row.map(Self::try_from).transpose()
    }

    pub async fn save(&self, pool: &SqlitePool) -> Result<(), PipelineError> {
        let flow_template = serde_json::to_string(&self.stages)?;
        let gate_results = serde_json::to_string(&self.gate_results)?;
        sqlx::query(
            r#"INSERT INTO task_pipelines (
                   task_id, flow_key, flow_version, current_stage_index,
                   flow_template, gate_results, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(task_id) DO UPDATE SET
                   flow_key = excluded.flow_key,
                   flow_version = excluded.flow_version,
                   current_stage_index = excluded.current_stage_index,
                   flow_template = excluded.flow_template,
                   gate_results = excluded.gate_results,
                   updated_at = excluded.updated_at"#,
        )
        .bind(self.task_id)
        .bind(&self.flow_key)
        .bind(i64::from(self.flow_version))
        .bind(self.current_stage_index as i64)
        .bind(flow_template)
        .bind(gate_results)
        .bind(self.created_at)
        .bind(self.updated_at)
        .execute(pool)
        .await?;
        Ok(())
    }
}

impl TryFrom<TaskPipelineRow> for TaskPipelineState {
    type Error = PipelineError;

    fn try_from(row: TaskPipelineRow) -> Result<Self, Self::Error> {
        let flow_version = u32::try_from(row.flow_version).map_err(|_| {
            PipelineError::InvalidTemplate("stored flow version is invalid".to_string())
        })?;
        let current_stage_index = usize::try_from(row.current_stage_index).map_err(|_| {
            PipelineError::InvalidTemplate("stored stage index is invalid".to_string())
        })?;
        let stages = serde_json::from_str(&row.flow_template)?;
        let gate_results = serde_json::from_str(&row.gate_results)?;
        Ok(Self {
            task_id: row.task_id,
            flow_key: row.flow_key,
            flow_version,
            current_stage_index,
            stages,
            gate_results,
            created_at: row.created_at,
            updated_at: row.updated_at,
        })
    }
}

#[cfg(test)]
mod tests {
    use uuid::Uuid;

    use super::{
        FlowTemplate, GateKind, GateResultStatus, TransitionStatus, approve_gate, assign_flow,
        attempt_transition, current_stage,
    };

    fn template() -> FlowTemplate {
        super::FlowTemplatesConfig::default()
            .templates
            .into_iter()
            .next()
            .unwrap()
    }

    #[test]
    fn human_approval_gate_blocks_until_approved() {
        let mut pipeline = assign_flow(Uuid::new_v4(), &template()).unwrap();
        attempt_transition(&mut pipeline).unwrap();
        attempt_transition(&mut pipeline).unwrap();
        attempt_transition(&mut pipeline).unwrap();

        let blocked = attempt_transition(&mut pipeline).unwrap();
        assert_eq!(blocked.status, TransitionStatus::Blocked);
        assert_eq!(current_stage(&pipeline).unwrap().key, "plan_review");
        assert_eq!(
            pipeline.gate_results["plan_review"].status,
            GateResultStatus::Blocked
        );

        approve_gate(&mut pipeline, "plan_review").unwrap();
        let advanced = attempt_transition(&mut pipeline).unwrap();

        assert_eq!(advanced.status, TransitionStatus::Advanced);
        assert_eq!(current_stage(&pipeline).unwrap().key, "implement");
        assert_eq!(
            pipeline.gate_results["plan_review"].status,
            GateResultStatus::Passed
        );
    }

    #[test]
    fn auto_gate_advances() {
        let mut pipeline = assign_flow(Uuid::new_v4(), &template()).unwrap();

        let result = attempt_transition(&mut pipeline).unwrap();

        assert_eq!(result.status, TransitionStatus::Advanced);
        assert_eq!(current_stage(&pipeline).unwrap().key, "brainstorm");
        assert_eq!(
            pipeline.gate_results["intake"].status,
            GateResultStatus::Passed
        );
    }

    #[test]
    fn happy_path_walk_reaches_ready_to_merge() {
        let mut pipeline = assign_flow(Uuid::new_v4(), &template()).unwrap();

        while current_stage(&pipeline).unwrap().key != "ready_to_merge" {
            let stage = current_stage(&pipeline).unwrap().clone();
            if stage.gate == GateKind::HumanApproval {
                approve_gate(&mut pipeline, &stage.key).unwrap();
            }
            let result = attempt_transition(&mut pipeline).unwrap();
            assert_eq!(result.status, TransitionStatus::Advanced);
        }

        assert_eq!(current_stage(&pipeline).unwrap().key, "ready_to_merge");
    }
}
