use axum::{Json, Router, extract::State, response::Json as ResponseJson, routing::get};
use db::models::{
    pipeline::{FlowTemplatesConfig, PipelineError, TaskPipelineState},
    project::Project,
    task::Task,
};
use deployment::Deployment;
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use utils::response::ApiResponse;

use crate::{DeploymentImpl, error::ApiError};

/// Request body for creating a local task.
#[derive(Debug, Deserialize, TS)]
pub struct CreateTaskRequest {
    pub title: String,
    pub description: Option<String>,
}

/// A local task paired with its pipeline state (if a flow has been assigned).
///
/// Returned by the list endpoint so the board can group cards by pipeline
/// stage and render per-card indicators without an extra request per task.
#[derive(Debug, Serialize, TS)]
pub struct TaskWithPipeline {
    pub task: Task,
    pub pipeline: Option<TaskPipelineState>,
}

fn pipeline_error(error: PipelineError) -> ApiError {
    match error {
        PipelineError::Database(error) => ApiError::Database(error),
        error => ApiError::BadRequest(error.to_string()),
    }
}

async fn list_tasks(
    State(deployment): State<DeploymentImpl>,
) -> Result<ResponseJson<ApiResponse<Vec<TaskWithPipeline>>>, ApiError> {
    let pool = &deployment.db().pool;
    let tasks = Task::find_all(pool).await?;

    let mut tasks_with_pipeline = Vec::with_capacity(tasks.len());
    for task in tasks {
        let pipeline = TaskPipelineState::find_by_task_id(pool, task.id)
            .await
            .map_err(pipeline_error)?;
        tasks_with_pipeline.push(TaskWithPipeline { task, pipeline });
    }

    Ok(ResponseJson(ApiResponse::success(tasks_with_pipeline)))
}

async fn create_task(
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<CreateTaskRequest>,
) -> Result<ResponseJson<ApiResponse<Task>>, ApiError> {
    let title = payload.title.trim();
    if title.is_empty() {
        return Err(ApiError::BadRequest(
            "Task title cannot be empty".to_string(),
        ));
    }

    let pool = &deployment.db().pool;
    let project = Project::find_or_create_local(pool).await?;
    let description = payload
        .description
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());

    let task = Task::create(pool, project.id, title, description).await?;
    Ok(ResponseJson(ApiResponse::success(task)))
}

async fn list_flows(
    State(deployment): State<DeploymentImpl>,
) -> ResponseJson<ApiResponse<FlowTemplatesConfig>> {
    ResponseJson(ApiResponse::success(
        deployment.flow_templates().to_config(),
    ))
}

pub fn router() -> Router<DeploymentImpl> {
    Router::new()
        .route("/tasks", get(list_tasks).post(create_task))
        .route("/flows", get(list_flows))
}
