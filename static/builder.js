let schema = {
  fields: [],
  settings: {
    backgroundImage: "",
    backgroundSize: "cover",
    backgroundOverlay: "rgba(0,0,0,0)",
    backgroundColor: "#f8fafc",
    cardColor: "#ffffff"
  }
};

// Application-specific field configuration loaded from shared app-config.js
const APP_CONFIG = window.APP_CONFIG || {};
const APPLICATION_GROUPS = window.APPLICATION_GROUPS || {};
let selectedFieldIndex = null;
let jobsRefreshTimer = null;
let autoRefreshEnabled = false;
let currentDirIndex = null;
let currentFileFieldId = null;

const CLUSTER_OPTIONS = {
  partitions: [],
  qos: []
};

const DEFAULT_PARTITIONS = ["standard", "gpu", "gpuready"];
const DEFAULT_QOS = ["normal", "high"];

async function loadClusterOptions() {
  try {
    const response = await fetch('/cluster-options');
    if (!response.ok) {
      return;
    }
    const data = await response.json();
    if (Array.isArray(data.partitions) && data.partitions.length) {
      CLUSTER_OPTIONS.partitions = data.partitions;
    }
    if (Array.isArray(data.qos) && data.qos.length) {
      CLUSTER_OPTIONS.qos = data.qos;
    }
  } catch (error) {
    console.warn('Unable to fetch cluster options:', error);
  }
}

function applyClusterOptionsToSchema(targetSchema) {
  if (!targetSchema || !Array.isArray(targetSchema.fields)) return;
  targetSchema.fields.forEach(field => {
    if (field.type === 'partition') {
      field.options = CLUSTER_OPTIONS.partitions.length ? CLUSTER_OPTIONS.partitions : DEFAULT_PARTITIONS;
    }
    if (field.type === 'qos') {
      field.options = CLUSTER_OPTIONS.qos.length ? CLUSTER_OPTIONS.qos : DEFAULT_QOS;
    }
  });
}

async function fetchTemplates() {
  try {
    const response = await fetch('/templates');
    if (!response.ok) return [];
    const result = await response.json();
    if (!Array.isArray(result)) return [];
    return result;
  } catch (error) {
    console.warn('Unable to fetch templates:', error);
    return [];
  }
}

async function saveTemplate() {
  const name = prompt('Template name');
  if (!name) return;

  try {
    const response = await fetch('/templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, schema })
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || 'Unable to save template');
    }
    alert(`Template '${name}' saved.`);
    await updateTemplateManager();
  } catch (error) {
    console.warn(error);
    alert(`Template '${name}' could not be saved.`);
  }
}

async function loadTemplate() {
  const templates = await fetchTemplates();
  if (!templates.length) {
    alert('No templates saved yet.');
    return;
  }

  const name = prompt('Enter template name to load:\n' + templates.map(t => t.name).join('\n'));
  const template = templates.find(t => t.name === name);
  if (!template) {
    alert('Template not found.');
    return;
  }

  schema = template.schema;
  applyClusterOptionsToSchema(schema);
  renderBuilder();
  alert(`Loaded template '${name}'.`);
}

async function renameTemplate() {
  const templates = await fetchTemplates();
  if (!templates.length) {
    alert('No templates available to rename.');
    return;
  }

  const oldName = prompt('Enter current template name:\n' + templates.map(t => t.name).join('\n'));
  if (!oldName) return;

  const existing = templates.find(t => t.name === oldName);
  if (!existing) {
    alert('Template not found.');
    return;
  }

  const newName = prompt('Enter new template name:', oldName);
  if (!newName || newName === oldName) {
    alert('Rename cancelled.');
    return;
  }

  try {
    const response = await fetch('/templates/rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ old_name: oldName, new_name: newName })
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || 'Rename failed');
    }
    alert(`Template renamed from '${oldName}' to '${newName}'.`);
    await updateTemplateManager();
  } catch (error) {
    console.warn(error);
    alert('Template rename failed.');
  }
}

async function deleteTemplate(name) {
  if (!confirm(`Delete template '${name}'?`)) return;

  try {
    const response = await fetch('/templates/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || 'Delete failed');
    }
    await updateTemplateManager();
    alert(`Template '${name}' deleted.`);
  } catch (error) {
    console.warn(error);
    alert('Unable to delete template.');
  }
}

async function openTemplateManager() {
  document.getElementById('template-manager-modal').style.display = 'flex';
  await updateTemplateManager();
}

function closeTemplateManager() {
  document.getElementById('template-manager-modal').style.display = 'none';
}

async function updateTemplateManager() {
  const templateList = document.getElementById('template-manager-list');
  const templates = await fetchTemplates();
  if (!templates.length) {
    templateList.innerHTML = '<div class="empty-state">No saved templates yet. Use Save Template to create one.</div>';
    return;
  }

  templateList.innerHTML = templates.map(template => {
    const jsonPreview = JSON.stringify(template.schema || {}, null, 2).slice(0, 200);
    return `
      <div class="template-card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
          <h4>${template.name}</h4>
          <div class="template-actions">
            <button class="btn btn-secondary" onclick="loadTemplateByName('${template.name.replace(/'/g, "\\'")}')">Load</button>
            <button class="btn btn-warning" onclick="renameTemplateByName('${template.name.replace(/'/g, "\\'")}')">Rename</button>
            <button class="btn btn-danger" onclick="deleteTemplate('${template.name.replace(/'/g, "\\'")}')">Delete</button>
          </div>
        </div>
        <pre style="max-height:100px; overflow:auto; background:#fff; border:1px solid #e2e8f0; padding:12px; border-radius:10px;">${jsonPreview}${jsonPreview.length === 200 ? '...' : ''}</pre>
      </div>
    `;
  }).join('');
}

async function loadTemplateByName(name) {
  const templates = await fetchTemplates();
  const template = templates.find(t => t.name === name);
  if (!template) {
    alert('Template not found.');
    return;
  }
  schema = template.schema;
  applyClusterOptionsToSchema(schema);
  renderBuilder();
  closeTemplateManager();
  alert(`Loaded template '${name}'.`);
}

async function renameTemplateByName(oldName) {
  const newName = prompt('Enter new template name:', oldName);
  if (!newName || newName === oldName) {
    return;
  }
  try {
    const response = await fetch('/templates/rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ old_name: oldName, new_name: newName })
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || 'Rename failed');
    }
    await updateTemplateManager();
    alert(`Template renamed from '${oldName}' to '${newName}'.`);
  } catch (error) {
    console.warn(error);
    alert('Template rename failed.');
  }
}

function renderBuilder() {
  const canvas = document.getElementById('canvas');
  canvas.innerHTML = '';
  schema.fields.forEach((field, i) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'form-element-wrapper';
    canvas.appendChild(wrapper);
    renderField(wrapper, field, i);
  });
  applyGlobalStyles();
}

// ======= INITIALIZATION =======
async function init() {
  await loadClusterOptions();
  applyGlobalStyles();
}
init();

// ======= DRAG & DROP =======
new Sortable(document.querySelector(".tool").parentElement, {
  group: { name: "fields", pull: "clone", put: false },
  sort: false
});

new Sortable(document.getElementById("canvas"), {
  group: "fields",
  animation: 150,

  onAdd: function (evt) {
    const type = evt.item.dataset.type;

    // Default field structure
    const field = {
      type,
      label: type.charAt(0).toUpperCase() + type.slice(1),
      value: "",
      required: false,
      style: {
        color: "#000000",
        fontFamily: "'Inter', sans-serif",
        fontSize: "16px",
        fontWeight: "normal",
        textAlign: "left",
        borderRadius: "4px",
        backgroundColor: "transparent",
        padding: "0px",
        margin: "10px 0px"
      }
    };

    // ===== BASIC FIELD CUSTOMIZATION =====

    if (type === "heading") {
      field.label = "Form Heading";
      field.size = "h2";
      field.bold = true;
      field.italic = false;
      field.align = "left";
      field.style.fontSize = "32px";
      field.style.fontWeight = "700";
      field.style.margin = "0px 0px 20px 0px";
    }

    if (type === "phone") {
      field.label = "Phone";
      field.showCountry = false;
      field.defaultCountry = "in";
      field.smartPlaceholder = true;
      field.placeholder = "+91 98765 43210";
      field.required = false;
      field.validate = true;
      field.errorMessage = "Please enter a valid phone number";
      field.style.width = "40%";
      field.style.borderColor = "#ccc";
    }

    if (type === "link") {
      field.label = "Website Link";
      field.placeholder = "https://";
    }

    if (type === "address") {
      field.label = "Address";
    }

    if (type === "name") {
      field.label = "Full Name";
    }

    if (type === "richtext") {
      field.label = "Text Block";
      field.content =
        "This is a rich text block. Click here to edit the content with <b>rich</b> formatting!";
      field.style.fontSize = "18px";
      field.style.color = "#475569";
      field.style.margin = "0px 0px 15px 0px";
    }

    if (type === "signature") {
      field.label = "Signature";
      field.required = true;
    }

    if (type === "section") {
      field.label = "New Section";
      field.description = "Section description goes here";
      field.style.borderBottom = "1px solid #e2e8f0";
      field.style.marginBottom = "20px";
    }

    if (type === "video") {
      field.label = "Video";
      field.src = "";
      field.placeholder = "Enter YouTube/Vimeo or MP4 URL";
    }

    if (type === "audio") {
      field.label = "Audio";
      field.src = "";
      field.placeholder = "Enter MP3/WAV URL";
    }

    if (type === "spacer") {
      field.label = "Spacer";
      field.height = "30px";
    }

    if (type === "jobname") {
      field.label = "Job Name";
      field.description = "Name of your SLURM job.";
      field.placeholder = "test_job";
    }

    if (type === "account") {
      field.label = "Account / Project ID";
      field.description = "SLURM account to charge.";
      field.placeholder = "cdac";
    }

    if (type === "partition") {
      field.label = "Partition";
      field.options = CLUSTER_OPTIONS.partitions.length ? CLUSTER_OPTIONS.partitions : DEFAULT_PARTITIONS;
    }

    if (type === "nodes") {
      field.label = "Number of Nodes";
      field.placeholder = "e.g. 2";
    }

    if (type === "ntasks") {
      field.label = "Total Tasks (MPI Ranks)";
      field.placeholder = "e.g. 16";
    }

    if (type === "ntasks_per_node") {
      field.label = "Tasks Per Node";
      field.placeholder = "e.g. 8";
    }

    if (type === "cpus_per_task") {
      field.label = "CPUs Per Task (OMP Threads)";
      field.placeholder = "e.g. 2";
    }

    if (type === "memory") {
      field.label = "Memory per Node (GB)";
      field.placeholder = "e.g. 128";
    }

    if (type === "gpus") {
      field.label = "GPUs per Node";
      field.placeholder = "e.g. 2";
    }

    if (type === "walltime") {
      field.label = "Wall Time (HH:MM:SS)";
      field.placeholder = "02:00:00";
    }

    if (type === "output") {
      field.label = "Output File";
      field.placeholder = "output_%j.log";
    }

    if (type === "error") {
      field.label = "Error File";
      field.placeholder = "error_%j.log";
    }

    if (type === "command") {
      field.label = "Execution Command";
      field.placeholder = "srun ./my_app";
    }

    if (type === "script_block") {
      field.label = "Custom Script Commands";
      field.placeholder = "Enter commands like:\n\necho \"Running...\"\nhmmbuild file1 file2";
    }

    if (type === "qos") {
      field.label = "Quality of Service (QoS)";
      field.options = CLUSTER_OPTIONS.qos.length ? CLUSTER_OPTIONS.qos : DEFAULT_QOS;
    }

    if (type === "constraint") {
      field.label = "Node Constraint";
      field.placeholder = "e.g. gpu, intel";
    }

    if (type === "exclusive") {
      field.label = "Node Usage";
      field.options = ["shared", "exclusive"];
    }

    if (type === "nodelist") {
      field.label = "Specific Nodes";
      field.placeholder = "gpu45,gpu46";
    }

    if (type === "dependency") {
      field.label = "Job Dependency";
      field.placeholder = "afterok:12345";
    }

    if (type === "array") {
      field.label = "Job Array";
      field.placeholder = "1-10";
    }

    if (type === "email") {
      field.label = "Email Notifications";
      field.placeholder = "user@example.com";
    }

    if (type === "workdir") {
      field.label = "Working Directory";
      field.placeholder = "/home/user/workdir";
    }

    // ================= ENVIRONMENT =================

    if (type === "modules") {
      field.label = "Modules to Load";
      field.placeholder = "gcc/10.2.0 openmpi/4.0.5";
    }

    if (type === "env") {
      field.label = "Environment Variables";
      field.placeholder = "VAR1=VAL1,VAR2=VAL2";
    }

    if (type === "source") {
      field.label = "Source Script";
      field.placeholder = "setup_env.sh";
    }

    if (type === "ulimit") {
      field.label = "Ulimit Settings";
      field.placeholder = "-s unlimited";
    }

    // ================= PERFORMANCE =================

    if (type === "cpu_bind") {
      field.label = "CPU Binding";
      field.placeholder = "cores";
    }

    if (type === "gpu_bind") {
      field.label = "GPU Binding";
      field.placeholder = "closest";
    }

    if (type === "numa") {
      field.label = "NUMA Control";
      field.placeholder = "--interleave=all";
    }

    if (type === "hint") {
      field.label = "SLURM Hint";
      field.placeholder = "compute_bound / memory_bound";
    }
    schema.fields.push(field);
    const index = schema.fields.length - 1;

    evt.item.className = "form-element-wrapper";
    renderField(evt.item, field, index);
  }
});

// ======= RENDER FIELD ON CANVAS =======
function renderField(item, field, index) {
  let html = "";

  // Base style string for wrapper or element
  const baseStyle = `
    color: ${field.style?.color || '#000'};
    font-family: ${field.style?.fontFamily || "'Inter', sans-serif"};
    font-size: ${field.style?.fontSize || '16px'};
    font-weight: ${field.style?.fontWeight || 'normal'};
    text-align: ${field.style?.textAlign || 'left'};
    border-radius: ${field.style?.borderRadius || '4px'};
    background-color: ${field.style?.backgroundColor || 'transparent'};
    padding: ${field.style?.padding || '0'};
    margin: ${field.style?.margin || '0'};
  `;

  if (field.type === "heading") {
    let fSize = field.style?.fontSize;
    if (!fSize || fSize === "16px") {
      fSize = field.size === 'h1' ? '40px' : field.size === 'h3' ? '24px' : '32px';
    }
    const hStyle = `
      ${baseStyle}
      font-size: ${fSize};
      font-weight: ${field.bold ? '700' : field.style?.fontWeight || '700'};
      font-style: ${field.italic ? 'italic' : 'normal'};
      margin: 0;
      line-height: 1.2;
    `;
    const tag = field.size || 'h2';
    html = `<${tag} class="heading-box" contenteditable="true" style="${hStyle}">${field.label}</${tag}>`;
  } else if (field.type === "richtext") {
    const rtStyle = `
      ${baseStyle}
      line-height: 1.6;
      color: ${field.style?.color || '#4b5563'};
    `;
    html = `<div class="richtext-box" contenteditable="true" style="${rtStyle}">${field.content}</div>`;
  } else if (field.type === "application") {
    html = `
      <div style="${baseStyle}">
        <label>Select Application</label>
        <select name="application" onchange="handleAppChange(this.value, this.parentElement)" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
          <option value="">Select Application</option>
          <optgroup label="Bioinformatics">
            <option value="MUMmer">MUMmer</option>
            <option value="HMMER">HMMER</option>
            <option value="MEME">MEME</option>
          </optgroup>
          <optgroup label="Molecular Dynamics">
            <option value="GROMACS">GROMACS</option>
            <option value="LAMMPS">LAMMPS</option>
            <option value="NAMD">NAMD</option>
          </optgroup>
          <optgroup label="CFD">
            <option value="OpenFOAM">OpenFOAM</option>
          </optgroup>
          <optgroup label="Weather">
            <option value="WRF-ARW">WRF-ARW</option>
          </optgroup>
        </select>
        <div id="app-dynamic-fields" style="margin-top: 20px;"></div>
      </div>
    `;
  } else if (field.type === "name") {
    html = `
    <div style="${baseStyle} display:flex; gap:10px;">
      <input type="text" placeholder="First Name" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
      <input type="text" placeholder="Last Name" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
    </div>
    `;
  } else if (field.type === "scale") {
    html = `<div style="${baseStyle}"><div class="scale-values">${Array.from({ length: 10 }, (_, i) => `<span class="scale-box">${i + 1}</span>`).join("")}</div></div>`;
  } else if (field.type === "star") {
    html = `<div style="${baseStyle}"><div class="stars">${"☆".repeat(5)}</div></div>`;
  } else if (field.type === "image") {
    if (field.src) {
      html = `<div style="${baseStyle}"><img src="${field.src}" style="width:100%; border-radius:8px;"></div>
                <div style="text-align:right; margin-top:5px;"><button onclick="triggerUpload(this, ${index})" style="font-size:12px; cursor:pointer; background:#eee; border:none; padding:4px 8px; border-radius:4px;">Change Image</button></div>`;
    } else {
      html = `
      <div style="${baseStyle}">
         <div style="margin-bottom:8px; display:flex; gap:15px; font-size:14px;">
            <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
              <input type="radio" name="builder_mode_image_${index}" value="upload" checked onchange="toggleFileModeBuilder(${index}, 'upload')"> 
              Upload Image
            </label>
            <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
              <input type="radio" name="builder_mode_image_${index}" value="path" onchange="toggleFileModeBuilder(${index}, 'path')"> 
              Provide Path/URL
            </label>
         </div>
         
         <div id="builder-container-upload-${index}">
           <input type="file" accept="image/*" onchange="handleBuilderUpload(this, ${index}, 'image')" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
         </div>
         
         <div id="builder-container-path-${index}" style="display:none;">
           <input type="text" id="builder-path-input-${index}" placeholder="Enter image URL..." oninput="previewBuilderImagePath(this, ${index})" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
           <div id="builder-path-preview-${index}" style="margin-top:8px; display:none;">
             <img id="builder-path-img-${index}" src="" alt="Image preview" style="width:100%; border-radius:8px; border:1px solid #ddd;" onerror="this.parentElement.style.display='none'">
           </div>
         </div>
      </div>
       `;
    }
  } else if (
    [
        // ===== BASIC =====
        "jobname", "account", "partition", "qos",
        "nodes", "ntasks", "ntasks_per_node", "cpus_per_task",
        "gpus", "memory", "walltime",
        "output", "error", "command",

        // ===== ADVANCED =====
        "dependency", "array", "constraint", "nodelist",
        "exclusive", "workdir", "email",

        // ===== ENVIRONMENT =====
        "modules", "env", "source", "ulimit",

        // ===== PERFORMANCE =====
        "cpu_bind", "gpu_bind", "numa", "hint"
    ].includes(field.type)
) {

    // ===== DROPDOWNS =====
    if (["partition", "qos", "exclusive"].includes(field.type)) {

        html = `
        <div style="${baseStyle}">
            <select style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
                <option value="">Select an option</option>
                ${(field.options || []).map(opt => `<option value="${opt}">${opt}</option>`).join("")}
            </select>
        </div>
        `;
    }

    // ===== NUMBER INPUTS =====
    else if (
        ["nodes", "ntasks", "ntasks_per_node", "cpus_per_task", "gpus", "memory"]
            .includes(field.type)
    ) {

        html = `
        <div style="${baseStyle}">
            <input type="number"
                placeholder="${field.placeholder || ''}"
                min="1"
                style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
        </div>
        `;
    }

    // ===== WALLTIME =====
    else if (field.type === "walltime") {

        html = `
        <div style="${baseStyle}">
            <input type="text"
                placeholder="HH:MM:SS"
                style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
        </div>
        `;
    }

    // ===== MODULES (SPECIAL UX) =====
    else if (field.type === "modules") {

        html = `
        <div style="${baseStyle}">
            <input type="text"
                placeholder="e.g. gcc/10.2.0 openmpi/4.0.5"
                style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
        </div>
        `;
    }

    // ===== DEFAULT TEXT INPUT =====
    else {

        html = `
        <div style="${baseStyle}">
            <input type="text"
                placeholder="${field.placeholder || ''}"
                style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
        </div>
        `;
    }

    // ===== SCRIPT BLOCK (TEXTAREA) =====
    if (field.type === "script_block") {
        html = `
        <div style="${baseStyle}">
            <textarea
                placeholder="${field.placeholder || ''}"
                rows="8"
                style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; font-family: monospace; resize: vertical;">
            </textarea>
        </div>
        `;
    }
  } else if (field.type === "video") {
    if (field.src) {
      if (field.src.includes('youtube.com') || field.src.includes('youtu.be')) {
        let embedUrl = field.src.replace("watch?v=", "embed/").replace("youtu.be/", "youtube.com/embed/");
        html = `<div style="${baseStyle}"><iframe src="${embedUrl}" style="width:100%; height:300px; border:none; border-radius:8px;" allowfullscreen></iframe></div>`;
      } else {
        html = `<div style="${baseStyle}"><video src="${field.src}" controls style="width:100%; border-radius:8px;"></video></div>`;
      }
      html += `<div style="text-align:right; margin-top:5px;"><button onclick="triggerUpload(this, ${index})" style="font-size:12px; cursor:pointer; background:#eee; border:none; padding:4px 8px; border-radius:4px;">Change Video</button></div>`;
    } else {
      html = `
      <div style="${baseStyle}">
         <div style="margin-bottom:8px; display:flex; gap:15px; font-size:14px;">
            <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
              <input type="radio" name="builder_mode_video_${index}" value="upload" checked onchange="toggleFileModeBuilder(${index}, 'upload')"> 
              Upload Video
            </label>
            <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
              <input type="radio" name="builder_mode_video_${index}" value="path" onchange="toggleFileModeBuilder(${index}, 'path')"> 
              Provide Path/URL
            </label>
         </div>
         
         <div id="builder-container-upload-${index}">
           <input type="file" accept="video/*" onchange="handleBuilderUpload(this, ${index}, 'video')" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
         </div>
         
         <div id="builder-container-path-${index}" style="display:none;">
           <input type="text" placeholder="Enter video URL..." onchange="handleBuilderPath(this, ${index}, 'video')" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
         </div>
      </div>
       `;
    }
  } else if (field.type === "audio") {
    if (field.src) {
      html = `<div style="${baseStyle}"><audio src="${field.src}" controls style="width:100%;"></audio></div>
              <div style="text-align:right; margin-top:5px;"><button onclick="triggerUpload(this, ${index})" style="font-size:12px; cursor:pointer; background:#eee; border:none; padding:4px 8px; border-radius:4px;">Change Audio</button></div>`;
    } else {
      html = `
      <div style="${baseStyle}">
         <div style="margin-bottom:8px; display:flex; gap:15px; font-size:14px;">
            <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
              <input type="radio" name="builder_mode_audio_${index}" value="upload" checked onchange="toggleFileModeBuilder(${index}, 'upload')"> 
              Upload Audio
            </label>
            <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
              <input type="radio" name="builder_mode_audio_${index}" value="path" onchange="toggleFileModeBuilder(${index}, 'path')"> 
              Provide Path/URL
            </label>
         </div>
         
         <div id="builder-container-upload-${index}">
           <input type="file" accept="audio/*" onchange="handleBuilderUpload(this, ${index}, 'audio')" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
         </div>
         
         <div id="builder-container-path-${index}" style="display:none;">
           <input type="text" placeholder="Enter audio URL..." onchange="handleBuilderPath(this, ${index}, 'audio')" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
         </div>
      </div>
       `;
    }
  } else if (field.type === "phone") {
    html = `<div style="${baseStyle}">
      <input type="tel" class="phone-input phone-input-${index}" placeholder="${field.placeholder || 'Enter phone number'}" 
        style="width:100%; padding:12px; border:1px solid #ddd; border-radius:8px; font-size:15px;">
    </div>`;
  } else if (field.type === "address") {
    html = `
      <div style="${baseStyle}">
        <div class="address-placeholder" style="border:1px solid #ddd; padding:12px; cursor:pointer; background:#f9f9f9; border-radius:4px; color:#666;">
          Click to enter address
        </div>
        <div class="address-block" style="display:none; margin-top:8px;">
          <input type="text" placeholder="Street" style="display:block; width:100%; margin-bottom:6px; padding:8px; border:1px solid #ddd; border-radius:4px;">
          <div style="display:flex; gap:6px; margin-bottom:6px;">
            <input type="text" placeholder="City" style="flex:1; padding:8px; border:1px solid #ddd; border-radius:4px;">
            <input type="text" placeholder="State" style="flex:1; padding:8px; border:1px solid #ddd; border-radius:4px;">
          </div>
          <div style="display:flex; gap:6px;">
            <input type="text" placeholder="ZIP" style="flex:1; padding:8px; border:1px solid #ddd; border-radius:4px;">
            <input type="text" placeholder="Country" style="flex:2; padding:8px; border:1px solid #ddd; border-radius:4px;">
          </div>
        </div>
      </div>
    `;

  } else if (field.type === "email") {
    html = `<div style="${baseStyle}"><input type="email" placeholder="example@example.com" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;"></div>`;
  } else if (field.type === "link") {
    html = `
      <div style="${baseStyle}">
        <div class="link-input-wrapper">
          <span class="icon">🔗</span>
          <input type="url" placeholder="${field.placeholder || 'https://'}" style="width:100%; padding:14px; padding-left:42px !important; border:1px solid #ddd; border-radius:6px;">
        </div>
      </div>`;
  } else if (field.type === "recaptcha") {
    html = `
    <div style="${baseStyle}">
      <div class="recaptcha-mockup">
        <div class="recaptcha-checkbox-wrapper"></div>
        <div class="recaptcha-text">I'm not a robot</div>
        <div class="recaptcha-logo-section">
          <div class="recaptcha-logo-img"></div>
          <div class="recaptcha-logo-text">reCAPTCHA</div>
          <div class="recaptcha-links">Privacy - Terms</div>
        </div>
      </div>
    </div>`;
  } else if (field.type === "signature") {
    const hasSig = !!field.value;
    html = `
      <div style="${baseStyle}">
        <div class="signature-wrapper">
          ${hasSig ?
        `<div style="margin-bottom:10px;"><img src="${field.value}" style="max-width:100%; max-height:100px;"></div>` :
        `
             <div style="margin-bottom:8px; display:flex; gap:15px; font-size:14px;">
                <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
                  <input type="radio" name="builder_mode_sig_${index}" value="upload" checked onchange="toggleFileModeBuilder(${index}, 'upload')"> 
                  Upload Signature
                </label>
                <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
                  <input type="radio" name="builder_mode_sig_${index}" value="path" onchange="toggleFileModeBuilder(${index}, 'path')"> 
                  Provide Path/URL
                </label>
             </div>

             <div id="builder-container-upload-${index}">
               <div style="position:relative; overflow:hidden; display:inline-block; width:100%;">
                 <input type="file" accept="image/*" onchange="handleBuilderUpload(this, ${index}, 'signature')" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;" />
               </div>
             </div>

             <div id="builder-container-path-${index}" style="display:none;">
                <input type="text" placeholder="Enter signature image URL..." onchange="handleBuilderPath(this, ${index}, 'signature')" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
             </div>
             `
      }
          <div class="signature-actions" style="margin-top:5px;">
            <button class="clear-signature" onclick="clearSignatureBuilder(this, ${index})">Clear</button>
          </div>
        </div>
      </div>
    `;
  } else if (field.type === "section") {
    html = `
      <div class="section-break-wrapper" style="border-bottom:${field.style?.borderBottom || '1px solid #e2e8f0'}; margin-bottom:${field.style?.marginBottom || '20px'};">
        <div class="section-break-title" contenteditable="true" style="color:${field.style?.color || 'inherit'}; cursor:text;">${field.label}</div>
        <div class="section-break-desc" contenteditable="true" style="cursor:text;">${field.description || ''}</div>
      </div>
    `;
  } else if (field.type === "spacer") {
    html = `<div class="spacer-block-viz" style="height:${field.height || '30px'};">Spacer ${field.height || '30px'}</div>`;
  } else if (field.type === "select") {
    const options = field.options || ['Option 1', 'Option 2', 'Option 3'];
    html = `<div style="${baseStyle}"><select style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
      <option value="">Select an option</option>
      ${options.map(opt => `<option value="${opt}">${opt}</option>`).join('')}
    </select></div>`;
  } else if (field.type === "radio" || field.type === "checkbox") {
    if (!field.options) { field.options = ['Option 1', 'Option 2', 'Option 3']; }
    const options = field.options;
    const isRadio = field.type === "radio";
    html = `<div style="${baseStyle}">
      <div class="options-list">
        ${options.map((opt, i) => `
          <div style="margin-bottom:8px; display:flex; align-items:center; gap:8px;">
             <input type="${isRadio ? 'radio' : 'checkbox'}" disabled ${isRadio ? 'name="radio_preview"' : ''} style="cursor:default;">
             <span class="option-text" contenteditable="true" style="flex:1; border-bottom:1px solid transparent; padding:2px; cursor:text; outline:none;" data-index="${i}">${opt}</span>
             <button class="delete-option-btn" data-index="${i}" style="opacity:0.5; border:none; background:none; cursor:pointer; font-size:18px; line-height:1; display:flex; align-items:center; color:#ef4444;" title="Remove Option">&times;</button>
          </div>
        `).join('')}
      </div>
      <button class="add-option-btn" style="margin-top:4px; border:1px dashed #cbd5e1; background:#f8fafc; color:#475569; width:100%; font-size:12px; padding:6px; cursor:pointer; border-radius:4px;">+ Add Option</button>
    </div>`;
  } else if (field.type === "file") {
    if (field.src) {
      // Show uploaded file preview
      const fileName = field.src.split('/').pop();
      html = `<div style="${baseStyle}">
        <div style="padding:12px; border:1px solid #ddd; border-radius:8px; background:#f9fafb; display:flex; align-items:center; gap:10px;">
          <span style="font-size:20px;">📎</span>
          <span style="flex:1; font-size:14px; color:#374151;">${fileName}</span>
          <button onclick="triggerUpload(this, ${index})" style="font-size:12px; cursor:pointer; background:#eee; border:none; padding:4px 8px; border-radius:4px;">Change</button>
        </div>
      </div>`;
    } else {
      html = `
      <div style="${baseStyle}">
         <div style="margin-bottom:8px; display:flex; gap:15px; font-size:14px;">
            <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
              <input type="radio" name="builder_mode_file_${index}" value="upload" checked onchange="toggleFileModeBuilder(${index}, 'upload')"> 
              Upload File
            </label>
            <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
              <input type="radio" name="builder_mode_file_${index}" value="path" onchange="toggleFileModeBuilder(${index}, 'path')"> 
              Provide Path/URL
            </label>
         </div>
         
         <div id="builder-container-upload-${index}">
           <input type="file" onchange="handleBuilderUpload(this, ${index}, 'file')" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
         </div>
         
         <div id="builder-container-path-${index}" style="display:none;">
           <input type="text" placeholder="Enter file URL..." onchange="handleBuilderPath(this, ${index}, 'file')" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;">
         </div>
      </div>`;
    }
  } else {
    html = `<div style="${baseStyle}"><input type="${field.type}" placeholder="${field.placeholder || ''}" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px;"></div>`;
  }


  // Final HTML assembly with Label and Remove button
  let finalHtml = "";
  if (field.type === "heading") {
    finalHtml = html;
  } else if (field.type === "richtext") {
    finalHtml = html;
  } else if (field.type === "section" || field.type === "spacer") {
    finalHtml = html;
  } else if (field.type === "application") {
    // application defines its own label inside the field markup
    finalHtml = html;
  } else {
    finalHtml = `<label class="editable-label" contenteditable="true" style="display:block; margin-bottom:8px; font-weight:600; font-size:14px; color:#333;">${field.label}</label>${html}`;
  }

  // Add common components
  finalHtml += `<button class="remove-btn">Remove</button>`;

  item.innerHTML = finalHtml;

  // -- Event Listeners and Initializations --

  // Option Edit Logic (Radio/Checkbox)
  if (field.type === "radio" || field.type === "checkbox") {
    const list = item.querySelector(".options-list");
    if (list) {
      list.querySelectorAll(".option-text").forEach((span) => {
        span.oninput = () => {
          const idx = parseInt(span.dataset.index);
          if (field.options && field.options[idx] !== undefined) {
            field.options[idx] = span.innerText;
          }
        };
        span.onfocus = () => { span.style.borderBottom = "1px dashed #ccc"; };
        span.onblur = () => { span.style.borderBottom = "1px solid transparent"; };
        span.onclick = (e) => e.stopPropagation();
        span.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            span.blur();
          }
        };
      });

      list.querySelectorAll(".delete-option-btn").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const idx = parseInt(btn.dataset.index);
          if (field.options) {
            field.options.splice(idx, 1);
            renderField(item, field, index);
            if (selectedFieldIndex === index) showSettings(field, item);
          }
        };
      });
    }

    const addBtn = item.querySelector(".add-option-btn");
    if (addBtn) {
      addBtn.onclick = (e) => {
        e.stopPropagation();
        if (!field.options) field.options = [];
        field.options.push(`Option ${field.options.length + 1}`);
        renderField(item, field, index);
        if (selectedFieldIndex === index) showSettings(field, item);
      };
    }
  }

  // Editable Label Logic
  const labelEl = item.querySelector(".editable-label");
  if (labelEl) {
    labelEl.oninput = () => { field.label = labelEl.innerText; };
    labelEl.onclick = (e) => e.stopPropagation();
  }

  // Heading Edit Logic
  if (field.type === "heading") {
    const box = item.querySelector(".heading-box");
    if (box) {
      box.oninput = () => { field.label = box.innerText; };
      box.onclick = (e) => e.stopPropagation();
    }
  }

  // Section Edit Logic
  if (field.type === "section") {
    const titleBox = item.querySelector(".section-break-title");
    const descBox = item.querySelector(".section-break-desc");
    if (titleBox) {
      titleBox.oninput = () => { field.label = titleBox.innerText; };
      titleBox.onclick = (e) => e.stopPropagation();
    }
    if (descBox) {
      descBox.oninput = () => { field.description = descBox.innerText; };
      descBox.onclick = (e) => e.stopPropagation();
    }
  }

  // Rich Text Edit Logic
  if (field.type === "richtext") {
    const box = item.querySelector(".richtext-box");
    if (box) {
      box.oninput = () => { field.content = box.innerHTML; };
      box.onclick = (e) => e.stopPropagation();
    }
  }

  // Remove Button Logic
  item.querySelector(".remove-btn").onclick = (e) => {
    e.stopPropagation();
    const idx = schema.fields.indexOf(field);
    if (idx !== -1) schema.fields.splice(idx, 1);
    item.remove();
  };

  // Field selection for settings
  item.onclick = (e) => {
    e.stopPropagation();
    selectedFieldIndex = index;
    // Highlight selected item
    document.querySelectorAll(".form-element-wrapper").forEach(el => el.classList.remove("selected"));
    item.classList.add("selected");
    showSettings(field, item);
  };

  // Address Toggle
  if (field.type === "address") {
    const placeholder = item.querySelector(".address-placeholder");
    const block = item.querySelector(".address-block");
    if (placeholder && block) {
      placeholder.onclick = (e) => {
        e.stopPropagation();
        placeholder.style.display = "none";
        block.style.display = "block";
      };
    }
  }

  // Phone Initialization
  if (field.type === "phone") {
    const pInput = item.querySelector(".phone-input");
    if (pInput && window.intlTelInput) {
      window.intlTelInput(pInput, {
        initialCountry: field.defaultCountry || "in",
        separateDialCode: true,
        allowDropdown: field.showCountry !== false,
        autoPlaceholder: field.smartPlaceholder ? "polite" : "off",
        formatOnDisplay: true,
        nationalMode: false,
        autoHideDialCode: false,
        utilsScript: "https://cdnjs.cloudflare.com/ajax/libs/intl-tel-input/17.0.19/js/utils.js"
      });
    }
  }


  // Star initialization (visuals)
  if (field.type === "star") {
    const stars = item.querySelectorAll(".stars")[0].children;
    // In builder we just show them, click doesn't need to save value but let's make it interactive
    item.querySelector(".stars").onclick = (e) => {
      e.stopPropagation();
      // No-op for now or visual only
    };
  }

  // reCAPTCHA Interaction
  if (field.type === "recaptcha") {
    const checkbox = item.querySelector(".recaptcha-checkbox-wrapper");
    if (checkbox) {
      checkbox.onclick = (e) => {
        e.stopPropagation();
        checkbox.classList.toggle("checked");
      };
    }
  }
}





// ======= SETTINGS PANEL =======
function showSettings(field, item) {
  const container = document.getElementById("settings-content");
  container.innerHTML = "";

  const refresh = () => {
    // If the item is still in the DOM, re-render it
    if (document.body.contains(item)) {
      const idx = schema.fields.indexOf(field);
      if (idx !== -1) {
        renderField(item, field, idx);
      }
    }
  };

  // Helper to create simple input
  const createInput = (labelText, type, value, onChange, options = null) => {
    const wrapper = document.createElement("div");
    wrapper.style.marginBottom = "8px";

    const lbl = document.createElement("label");
    lbl.innerText = labelText;
    lbl.style.fontWeight = "600";
    lbl.style.fontSize = "12px";
    lbl.style.color = "#444";
    lbl.style.marginBottom = "4px";
    wrapper.appendChild(lbl);

    let input;
    if (options) {
      input = document.createElement("select");
      input.style.width = "100%";
      input.style.padding = "6px";
      input.style.border = "1px solid #ccc";
      input.style.borderRadius = "4px";

      options.forEach(optVal => {
        const opt = document.createElement("option");
        opt.value = optVal;
        opt.textContent = optVal.toUpperCase();
        if (value === optVal) opt.selected = true;
        input.appendChild(opt);
      });
      input.onchange = (e) => onChange(e.target.value);
    } else if (type === "checkbox") {
      input = document.createElement("input");
      input.type = "checkbox";
      input.checked = value;
      input.onchange = (e) => onChange(e.target.checked);
      // inline checkbox style
      wrapper.style.display = "flex";
      wrapper.style.alignItems = "center";
      wrapper.style.gap = "8px";
      lbl.style.marginBottom = "0";
      wrapper.appendChild(input); // swap order for checkbox
      wrapper.insertBefore(input, lbl);
      container.appendChild(wrapper);
      return;
    } else {
      input = document.createElement("input");
      input.type = type;
      input.value = value || "";
      input.style.width = "100%";
      input.style.padding = "6px";
      input.style.border = "1px solid #ccc";
      input.style.borderRadius = "4px";
      input.oninput = (e) => onChange(e.target.value);
    }
    wrapper.appendChild(input);
    container.appendChild(wrapper);
  };

  const createSection = (title) => {
    const h4 = document.createElement("h4");
    h4.innerText = title;
    h4.style.margin = "12px 0 8px 0";
    h4.style.fontSize = "13px";
    h4.style.textTransform = "uppercase";
    h4.style.color = "#888";
    h4.style.borderBottom = "1px solid #eee";
    h4.style.paddingBottom = "4px";
    container.appendChild(h4);
  };

  // --- GENERAL SETTINGS ---
  createSection("General");
  createInput(field.type === "section" ? "Section Title" : "Label", "text", field.label, val => { field.label = val; refresh(); });
  if (field.type !== "section") {
    createInput("Required", "checkbox", field.required || false, val => { field.required = val; refresh(); });
  }

  // --- TYPOGRAPHY ---
  createSection("Typography");
  createInput("Font Family", "select", field.style.fontFamily || "Arial, sans-serif", val => { field.style.fontFamily = val; refresh(); }, ["Arial, sans-serif", "'Courier New', Courier, monospace", "'Times New Roman', Times, serif", "Verdana, sans-serif", "Georgia, serif", "Impact, charcoal, sans-serif"]);
  createInput("Font Size", "select", field.style.fontSize || "16px", val => { field.style.fontSize = val; refresh(); }, ["12px", "14px", "16px", "18px", "20px", "24px", "32px"]);
  createInput("Text Color", "color", field.style.color || "#000000", val => { field.style.color = val; refresh(); });
  createInput("Bold", "checkbox", field.style.fontWeight === "bold", val => { field.style.fontWeight = val ? "bold" : "normal"; refresh(); });
  createInput("Italic", "checkbox", field.style.fontStyle === "italic", val => { field.style.fontStyle = val ? "italic" : "normal"; refresh(); });
  createInput("Alignment", "select", field.style.textAlign || "left", val => { field.style.textAlign = val; refresh(); }, ["left", "center", "right"]);


  // --- APPEARANCE & LAYOUT ---
  createSection("Appearance");
  createInput("Background Color", "color", (field.style.backgroundColor === "transparent" || !field.style.backgroundColor) ? "#ffffff" : field.style.backgroundColor, val => { field.style.backgroundColor = val; refresh(); });
  createInput("Border Radius", "text", field.style.borderRadius || "0px", val => { field.style.borderRadius = val; refresh(); });
  if (field.type === "phone") {
    createInput("Border Color", "color", field.style.borderColor || "#cccccc", val => { field.style.borderColor = val; refresh(); });
    createInput("Width", "select", field.style.width === "50%" ? "50%" : "100%", val => { field.style.width = val; refresh(); }, ["100%", "50%"]);
  }

  createSection("Spacing");
  createInput("Padding (e.g. 10px)", "text", field.style.padding || "0px", val => { field.style.padding = val; refresh(); });
  createInput("Margin (e.g. 10px 0)", "text", field.style.margin || "0px", val => { field.style.margin = val; refresh(); });

  // --- ELEMENT SPECIFIC ---
  if (field.type === "heading") {
    createSection("Heading Options");
    createInput("Size Tag", "select", field.size || "h2", val => { field.size = val; refresh(); }, ["h1", "h2", "h3", "h4"]);
  }

  if (field.type === "phone") {
    createSection("Phone Options");
    createInput("Placeholder Text", "text", field.placeholder, val => { field.placeholder = val; refresh(); });
    createInput("Show Country Selector", "checkbox", field.showCountry, val => { field.showCountry = val; refresh(); });
    createInput("Smart Placeholder", "checkbox", field.smartPlaceholder, val => { field.smartPlaceholder = val; refresh(); });

    // Simplified Default Country Selector using standard dropdown
    const countriesData = window.intlTelInputGlobals?.getCountryData() || [];
    const countryOptions = countriesData.map(c => c.iso2); // value
    // We need a way to show names in the dropdown but store iso2. 
    // createInput's select implementation takes an array of strings. 
    // We'll interpret the array of strings or need a better createInput. 
    // For now, let's just make a custom select here since createInput is simple.

    const countryWrapper = document.createElement("div");
    countryWrapper.style.marginBottom = "8px";
    const countryLabel = document.createElement("label");
    countryLabel.innerText = "Default Country";
    countryLabel.style.fontWeight = "600";
    countryLabel.style.fontSize = "12px";
    countryLabel.style.color = "#444";
    countryLabel.style.marginBottom = "4px";
    countryLabel.style.display = "block";

    const countrySelect = document.createElement("select");
    countrySelect.style.width = "100%";
    countrySelect.style.padding = "6px";
    countrySelect.style.border = "1px solid #ccc";
    countrySelect.style.borderRadius = "4px";

    // Add "Auto" option
    const autoOpt = document.createElement("option");
    autoOpt.value = "auto";
    autoOpt.textContent = "Auto Detect";
    if (!field.defaultCountry || field.defaultCountry === "auto") autoOpt.selected = true;
    countrySelect.appendChild(autoOpt);

    countriesData.forEach(c => {
      const opt = document.createElement("option");
      opt.value = c.iso2;
      opt.textContent = `${c.name} (+${c.dialCode})`;
      if (field.defaultCountry === c.iso2) opt.selected = true;
      countrySelect.appendChild(opt);
    });

    countrySelect.onchange = (e) => {
      field.defaultCountry = e.target.value;
      refresh();
    };

    countryWrapper.appendChild(countryLabel);
    countryWrapper.appendChild(countrySelect);
    container.appendChild(countryWrapper);

    // Show Country Checkbox
    createInput("Show Country Dropdown", "checkbox", field.showCountry !== false, val => { field.showCountry = val; refresh(); });

    createSection("Validation");
    createInput("Validate Number", "checkbox", field.validate, val => { field.validate = val; });
    createInput("Error Message", "text", field.errorMessage || "Invalid phone number", val => { field.errorMessage = val; refresh(); });
  }

  if (field.type === "link") {
    createInput("Placeholder Text", "text", field.placeholder, val => { field.placeholder = val; refresh(); });
  }

  if (field.type === "video" || field.type === "audio") {
    createSection("Media Source");
    createInput("Source URL", "text", field.src, val => { field.src = val; refresh(); });
    createInput("Placeholder", "text", field.placeholder, val => { field.placeholder = val; refresh(); });
  }

  if (field.type === "section") {
    createSection("Section Options");
    createInput("Description", "textarea", field.description, val => { field.description = val; refresh(); });
    // Use 'textarea' manually or just 'text' key but implemented as textarea in createInput? 
    // createInput only supports text/checkbox/select/color. Let's use 'text' for now.
    createInput("Border Bottom", "select", field.style.borderBottom || "1px solid #e2e8f0", val => { field.style.borderBottom = val; refresh(); }, ["none", "1px solid #e2e8f0", "2px solid #e2e8f0", "1px dashed #e2e8f0"]);
  }

  if (field.type === "spacer") {
    createSection("Spacer Options");
    createInput("Height", "select", field.height || "30px", val => { field.height = val; refresh(); }, ["10px", "20px", "30px", "50px", "80px", "100px"]);
  }

  if (["select", "radio", "checkbox", "system", "qos", "binding", "exclusive", "partition"].includes(field.type)) {
    createSection("Options");
    const optionsContainer = document.createElement("div");
    optionsContainer.style.marginBottom = "12px";

    const optionsList = document.createElement("div");
    optionsList.style.display = "flex";
    optionsList.style.flexDirection = "column";
    optionsList.style.gap = "8px";

    const renderOptions = () => {
      optionsList.innerHTML = "";
      (field.options || []).forEach((opt, idx) => {
        const optRow = document.createElement("div");
        optRow.style.display = "flex";
        optRow.style.gap = "8px";
        optRow.style.alignItems = "center";

        const optInput = document.createElement("input");
        optInput.type = "text";
        optInput.value = opt;
        optInput.style.flex = "1";
        optInput.style.padding = "6px";
        optInput.style.border = "1px solid #ddd";
        optInput.style.borderRadius = "4px";
        optInput.style.fontSize = "12px";
        optInput.onchange = () => {
          field.options[idx] = optInput.value;
          refresh();
        };

        const deleteBtn = document.createElement("button");
        deleteBtn.innerText = "×";
        deleteBtn.style.padding = "6px 10px";
        deleteBtn.style.border = "1px solid #ddd";
        deleteBtn.style.borderRadius = "4px";
        deleteBtn.style.background = "#fff";
        deleteBtn.style.cursor = "pointer";
        deleteBtn.style.fontSize = "16px";
        deleteBtn.onclick = () => {
          field.options.splice(idx, 1);
          renderOptions();
          refresh();
        };

        optRow.appendChild(optInput);
        optRow.appendChild(deleteBtn);
        optionsList.appendChild(optRow);
      });
    };

    renderOptions();

    const addBtn = document.createElement("button");
    addBtn.innerText = "+ Add Option";
    addBtn.style.width = "100%";
    addBtn.style.padding = "8px";
    addBtn.style.border = "1px solid #ddd";
    addBtn.style.borderRadius = "4px";
    addBtn.style.background = "#f8f9fa";
    addBtn.style.cursor = "pointer";
    addBtn.style.fontSize = "12px";
    addBtn.style.marginTop = "8px";
    addBtn.onclick = () => {
      if (!field.options) field.options = [];
      field.options.push(`Option ${field.options.length + 1}`);
      renderOptions();
      refresh();
    };

    optionsContainer.appendChild(optionsList);
    optionsContainer.appendChild(addBtn);
    container.appendChild(optionsContainer);
  }
}

// ======= GLOBAL DESIGN SETTINGS =======
function applyGlobalStyles() {
  const canvasArea = document.querySelector(".canvas-area");
  const canvas = document.getElementById("canvas");

  if (canvasArea) {
    canvasArea.style.backgroundColor = schema.settings.backgroundColor || "#f0f2f5";
    canvasArea.style.backgroundImage = "none";
  }

  if (canvas && schema.settings) {
    if (schema.settings.backgroundImage) {
      canvas.style.backgroundImage = `url(${schema.settings.backgroundImage})`;
      canvas.style.backgroundSize = schema.settings.backgroundSize || "cover";
      canvas.style.backgroundPosition = "center";
      canvas.style.backgroundRepeat = "no-repeat";
      // Ensure text is readable if image is dark? User can adjust cardColor or text color.
    } else {
      canvas.style.backgroundImage = "none";
      canvas.style.backgroundColor = schema.settings.cardColor || "#ffffff";
    }
  }
}

// ======= GLOBAL SETTINGS =======
function showGlobalSettings() {
  const container = document.getElementById("settings-content");
  container.innerHTML = "<h3>Form Design</h3>";

  const createInput = (labelText, type, value, onChange, options = null) => {
    const wrapper = document.createElement("div");
    wrapper.style.marginBottom = "15px";

    const lbl = document.createElement("label");
    lbl.innerText = labelText;
    lbl.style.fontWeight = "600";
    lbl.style.fontSize = "13px";
    lbl.style.display = "block";
    lbl.style.marginBottom = "6px";
    wrapper.appendChild(lbl);

    let input;
    if (options) {
      input = document.createElement("select");
      input.style.width = "100%";
      input.style.padding = "8px";
      input.style.border = "1px solid #ddd";
      input.style.borderRadius = "6px";
      options.forEach(optVal => {
        const opt = document.createElement("option");
        opt.value = optVal;
        opt.textContent = optVal;
        if (value === optVal) opt.selected = true;
        input.appendChild(opt);
      });
      input.onchange = (e) => onChange(e.target.value);
    } else {
      input = document.createElement("input");
      input.type = type;
      input.value = value || "";
      input.style.width = "100%";
      input.style.padding = "8px";
      input.style.border = "1px solid #ddd";
      input.style.borderRadius = "6px";
      input.oninput = (e) => onChange(e.target.value);
    }
    wrapper.appendChild(input);
    container.appendChild(wrapper);
  };

  // Background Image Upload
  const imgWrapper = document.createElement("div");
  imgWrapper.style.marginBottom = "15px";
  const imgLbl = document.createElement("label");
  imgLbl.innerText = "Background Image";
  imgLbl.style.fontWeight = "600";
  imgLbl.style.fontSize = "13px";
  imgLbl.style.display = "block";
  imgLbl.style.marginBottom = "6px";
  imgWrapper.appendChild(imgLbl);

  const imgInput = document.createElement("input");
  imgInput.type = "file";
  imgInput.accept = "image/*";
  imgInput.style.width = "100%";
  imgInput.style.fontSize = "12px";

  const clearBtn = document.createElement("button");
  clearBtn.innerText = "Clear Image";
  clearBtn.style.marginTop = "8px";
  clearBtn.style.padding = "4px 8px";
  clearBtn.style.fontSize = "11px";
  clearBtn.style.display = schema.settings.backgroundImage ? "block" : "none";
  clearBtn.onclick = () => {
    schema.settings.backgroundImage = "";
    previewForm();
    imgInput.value = "";
    clearBtn.style.display = "none";
  };

  imgInput.onchange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        schema.settings.backgroundImage = event.target.result;
        clearBtn.style.display = "block";
        applyGlobalStyles();
        const preview = document.getElementById("preview");
        if (preview && preview.style.display !== 'none') previewForm();
      };
      reader.readAsDataURL(file);
    }
  };

  imgWrapper.appendChild(imgInput);
  imgWrapper.appendChild(clearBtn);
  container.appendChild(imgWrapper);

  createInput("Background Color", "color", schema.settings.backgroundColor, val => {
    schema.settings.backgroundColor = val;
    applyGlobalStyles();
    const preview = document.getElementById("preview");
    if (preview && preview.style.display !== 'none') previewForm();
  });

  createInput("Background Size", "select", schema.settings.backgroundSize, val => {
    schema.settings.backgroundSize = val;
    applyGlobalStyles();
    const preview = document.getElementById("preview");
    if (preview && preview.style.display !== 'none') previewForm();
  }, ["cover", "contain", "auto"]);

  createInput("Card Background", "color", schema.settings.cardColor, val => {
    schema.settings.cardColor = val;
    applyGlobalStyles();
    const preview = document.getElementById("preview");
    if (preview && preview.style.display !== 'none') previewForm();
  });

  createInput("Submit Button Text", "text", schema.settings.submitText || "Submit", val => {
    schema.settings.submitText = val;
    const preview = document.getElementById("preview");
    if (preview && preview.style.display !== 'none') previewForm();
  });
}

function saveForm() {
  if (!schema.fields || schema.fields.length === 0) {
    alert("Please add at least one field to the form before saving!");
    return;
  }

  fetch("/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(schema)
  }).then(res => res.json())
    .then(data => {
      alert("✅ Form saved successfully! You can now click 'Open Live' to view it.");
    })
    .catch(err => {
      console.error("Error saving form:", err);
      alert("Error saving form");
    });
}

function previewForm() {
  console.log("Preview clicked, schema.fields:", schema.fields);

  const previewDiv = document.getElementById("preview");
  previewDiv.innerHTML = "";

  if (schema.settings.backgroundImage) {
    previewDiv.style.backgroundImage = `url(${schema.settings.backgroundImage})`;
    previewDiv.style.backgroundSize = schema.settings.backgroundSize || "cover";
    previewDiv.style.backgroundPosition = "center";
    previewDiv.style.backgroundAttachment = "fixed";
  } else {
    previewDiv.style.backgroundColor = schema.settings.backgroundColor;
    previewDiv.style.backgroundImage = "none";
  }

  previewDiv.style.padding = "20px";
  previewDiv.style.borderRadius = "8px";
  previewDiv.style.minHeight = "500px";
  previewDiv.style.display = "flex";
  previewDiv.style.flexDirection = "column";
  previewDiv.style.alignItems = "center";

  if (!schema.fields || schema.fields.length === 0) {
    previewDiv.innerHTML = `<div style="text-align:center; color:#999; padding:40px;">
      <p style="font-size:16px; margin:0;">No fields added yet</p>
      <p style="font-size:14px; color:#bbb;">Drag fields from the left panel to the canvas first</p>
    </div>`;
    return;
  }

  // Create device view buttons
  const buttonContainer = document.createElement("div");
  buttonContainer.style.marginBottom = "20px";
  buttonContainer.style.display = "flex";
  buttonContainer.style.gap = "8px";
  buttonContainer.style.justifyContent = "center";
  buttonContainer.style.width = "100%";

  const deviceButtons = [
    { label: "📱 Mobile", width: "375px", padding: "20px", fontSize: "14px" },
    { label: "📱 Tablet", width: "768px", padding: "25px", fontSize: "15px" },
    { label: "🖥️ Desktop", width: "100%", padding: "40px", fontSize: "16px" }
  ];

  let currentDevice = { width: "100%", padding: "40px", fontSize: "16px" };

  const formContainer = document.createElement("div");
  formContainer.id = "form-preview-container";
  formContainer.style.transition = "all 0.3s ease";
  formContainer.style.margin = "0 auto";
  formContainer.style.width = currentDevice.width;
  formContainer.style.maxWidth = "none";
  if (schema.settings.backgroundImage) {
    formContainer.style.backgroundImage = `url(${schema.settings.backgroundImage})`;
    formContainer.style.backgroundSize = schema.settings.backgroundSize || "cover";
    formContainer.style.backgroundPosition = "center";
  } else {
    formContainer.style.backgroundColor = schema.settings.cardColor || "#ffffff";
  }
  formContainer.style.padding = currentDevice.padding;
  formContainer.style.borderRadius = "12px";
  formContainer.style.border = "2px solid #ddd";
  formContainer.style.boxShadow = "0 4px 6px rgba(0,0,0,0.1)";
  formContainer.style.overflowX = "auto";

  const updateFormStyles = () => {
    const isMobile = currentDevice.width === "375px";
    const isTablet = currentDevice.width === "768px";

    schema.fields.forEach((f, idx) => {
      const field = formContainer.children[idx];
      if (!field) return;

      const inputs = field.querySelectorAll("input, label");
      inputs.forEach(input => {
        if (input.tagName === "INPUT") {
          // Responsive input sizing
          if (isMobile) {
            input.style.fontSize = "14px";
            input.style.padding = "10px";
            input.style.width = "100%";
          } else if (isTablet) {
            input.style.fontSize = "15px";
            input.style.padding = "12px";
            input.style.width = "100%";
          } else {
            input.style.fontSize = "16px";
            input.style.padding = "12px";
            input.style.width = "100%";
          }
        } else if (input.tagName === "LABEL") {
          // Responsive label sizing
          if (isMobile) {
            input.style.fontSize = "13px";
            input.style.marginBottom = "6px";
          } else if (isTablet) {
            input.style.fontSize = "14px";
            input.style.marginBottom = "8px";
          } else {
            input.style.fontSize = "14px";
            input.style.marginBottom = "8px";
          }
        }
      });
    });
  };

  deviceButtons.forEach((device, index) => {
    const btn = document.createElement("button");
    btn.innerText = device.label;
    btn.style.padding = "10px 18px";
    btn.style.border = "2px solid #d1d5db";
    btn.style.borderRadius = "6px";
    btn.style.backgroundColor = index === 2 ? "#4f46e5" : "#fff";
    btn.style.color = index === 2 ? "white" : "#374151";
    btn.style.cursor = "pointer";
    btn.style.fontWeight = "600";
    btn.style.transition = "all 0.2s";
    btn.style.fontSize = "14px";

    btn.onmouseover = () => {
      if (btn.style.backgroundColor !== "#4f46e5") {
        btn.style.backgroundColor = "#f3f4f6";
      }
    };

    btn.onmouseout = () => {
      if (btn.style.backgroundColor === "#f3f4f6") {
        btn.style.backgroundColor = "#fff";
      }
    };

    btn.onclick = () => {
      currentDevice = { width: device.width, padding: device.padding, fontSize: device.fontSize };
      formContainer.style.width = device.width;
      formContainer.style.padding = device.padding;

      // Update button styles
      document.querySelectorAll("#preview > div:first-child button").forEach((b, i) => {
        if (i === index) {
          b.style.backgroundColor = "#4f46e5";
          b.style.color = "white";
          b.style.borderColor = "#4f46e5";
        } else {
          b.style.backgroundColor = "#fff";
          b.style.color = "#374151";
          b.style.borderColor = "#d1d5db";
        }
      });

      updateFormStyles();
    };

    buttonContainer.appendChild(btn);
  });

  previewDiv.appendChild(buttonContainer);
  previewDiv.appendChild(formContainer);

  // Determine if mobile based on current device
  const isMobile = currentDevice.width === "375px";
  const isTablet = currentDevice.width === "768px";

  let fieldFontSize = "16px";
  let inputPadding = "12px";

  if (isMobile) {
    fieldFontSize = "14px";
    inputPadding = "10px";
  } else if (isTablet) {
    fieldFontSize = "15px";
    inputPadding = "12px";
  }

  schema.fields.forEach((f, fieldIndex) => {
    const field = document.createElement("div");
    field.className = "preview-field";
    field.style.marginBottom = "16px";

    // Responsive styles based on device
    const isMobileField = currentDevice.width === "375px";
    const isTabletField = currentDevice.width === "768px";

    let labelFontSize = "14px";
    let labelMarginBottom = "6px";

    if (isMobileField) {
      labelFontSize = "13px";
      labelMarginBottom = "6px";
    } else if (isTabletField) {
      labelFontSize = "14px";
      labelMarginBottom = "8px";
    }

    // Base style for preview
    const baseStyle = `
      color: ${f.style?.color || '#000'};
      font-family: ${f.style?.fontFamily || 'Arial'};
      font-size: ${fieldFontSize};
      font-weight: ${f.style?.fontWeight || 'normal'};
      text-align: ${f.style?.textAlign || 'left'};
      border-radius: ${f.style?.borderRadius || '4px'};
      background-color: ${f.style?.backgroundColor || 'transparent'};
      padding: ${f.style?.padding || '0'};
      margin: ${f.style?.margin || '0'};
    `;

    let html = "";
    if (f.type === "heading") {
      const headingSize = (f.style?.fontSize && f.style.fontSize !== '16px') ? f.style.fontSize : (isMobile ? "24px" : isTablet ? "28px" : "32px");
      const hStyle = `
        ${baseStyle}
        font-size: ${headingSize};
        font-weight: ${f.bold ? 'bold' : f.style?.fontWeight || 'bold'};
        font-style: ${f.italic ? 'italic' : 'normal'};
        margin: 0 0 16px 0;
      `;
      const tag = f.size || 'h2';
      html = `<${tag} style="${hStyle}">${f.label}</${tag}>`;
    } else if (f.type === "richtext") {
      html = `<div style="${baseStyle}">${f.content}</div>`;
    } else if (f.type === "name") {
      const inputWidth = isMobile ? "100%" : "calc(50% - 5px)";
      html = `<div style="${baseStyle} display:flex; gap:10px; flex-wrap: wrap;">
        <input type="text" placeholder="First Name" style="width:${inputWidth}; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; font-size:${fieldFontSize}; box-sizing:border-box;">
        <input type="text" placeholder="Last Name" style="width:${inputWidth}; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; font-size:${fieldFontSize}; box-sizing:border-box;">
      </div>`;
    } else if (f.type === "scale") {
      const scaleBoxSize = isMobile ? "30px" : "40px";
      html = `<div style="${baseStyle}"><div class="scale-values" style="display:flex; flex-wrap:wrap; gap:4px;">${Array.from({ length: 10 }, (_, i) => `<span class="scale-box" style="width:${scaleBoxSize}; height:${scaleBoxSize}; display:flex; align-items:center; justify-content:center; cursor:pointer;" onclick="this.parentElement.querySelectorAll('.scale-box').forEach(b=>b.classList.remove('active')); this.classList.add('active');">${i + 1}</span>`).join("")}</div></div>`;
    } else if (f.type === "star") {
      const starSize = isMobile ? "24px" : "28px";
      html = `<div style="${baseStyle}"><div class="stars" style="font-size:${starSize}; cursor:pointer;" onclick="const spans = this.children; const idx = Array.from(spans).indexOf(event.target); if(idx!==-1) Array.from(spans).forEach((s,i) => s.innerText = i <= idx ? '★' : '☆');">${"<span>☆</span>".repeat(5)}</div></div>`;
    } else if (f.type === "image" || f.type === "video") {
      html = `<div style="${baseStyle}"><input type="file" style="width:100%; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; box-sizing:border-box;"></div>`;
    } else if (f.type === "address") {
      html = `
        <div style="${baseStyle}">
        <div class="address-placeholder" style="border:1px solid #ccc; padding:${inputPadding}; cursor:pointer; background:#f9f9f9; border-radius:4px; font-size:${fieldFontSize};">
          Click to enter address
        </div>
        <div class="address-block" style="display:none; margin-top:8px;">
          <input type="text" placeholder="Street" style="display:block; width:100%; margin-bottom:6px; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; font-size:${fieldFontSize}; box-sizing:border-box;">
          <input type="text" placeholder="City" style="display:block; width:100%; margin-bottom:6px; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; font-size:${fieldFontSize}; box-sizing:border-box;">
          <input type="text" placeholder="State" style="display:block; width:100%; margin-bottom:6px; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; font-size:${fieldFontSize}; box-sizing:border-box;">
          <input type="text" placeholder="Country" style="display:block; width:100%; margin-bottom:6px; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; font-size:${fieldFontSize}; box-sizing:border-box;">
          <input type="text" placeholder="ZIP Code" style="display:block; width:100%; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; font-size:${fieldFontSize}; box-sizing:border-box;">
        </div>
        </div>
      `;
    } else if (f.type === "email") {
      html = `<div style="${baseStyle}"><input type="email" placeholder="example@example.com" style="width:100%; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; font-size:${fieldFontSize}; box-sizing:border-box;"></div>`;
    } else if (f.type === "phone") {
      html = `<div style="${baseStyle}"><input type="tel" class="phone-input" placeholder="Phone number" style="width:100%; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; font-size:${fieldFontSize}; box-sizing:border-box;"></div>`;
    } else if (f.type === "link") {
      html = `
        <div style="${baseStyle}">
          <div class="link-input-wrapper">
            <span class="icon">🔗</span>
            <input type="url" placeholder="${f.placeholder || 'https://'}" style="width:100%; padding:14px; padding-left:42px !important; border:1px solid #ccc; border-radius:6px; font-size:16px; box-sizing:border-box;">
          </div>
        </div>`;
    } else if (f.type === "recaptcha") {
      html = `
        <div style="${baseStyle}">
          <div class="recaptcha-mockup" style="transform: scale(${isMobile ? 0.8 : 1}); transform-origin: left center;">
            <div class="recaptcha-checkbox-wrapper"></div>
            <div class="recaptcha-text">I'm not a robot</div>
            <div class="recaptcha-logo-section">
              <div class="recaptcha-logo-img"></div>
              <div class="recaptcha-logo-text">reCAPTCHA</div>
              <div class="recaptcha-links">Privacy - Terms</div>
            </div>
          </div>
        </div>`;
    } else if (f.type === "signature") {
      html = `
        <div style="${baseStyle}">
          <div class="signature-wrapper">
            <div style="height:120px; display:flex; align-items:center; justify-content:center; color:#94a3b8; border:1px dashed #cbd5e1; border-radius:4px; background:#f8fafc;">
              Draw signature here
            </div>
            <div class="signature-actions">
              <button class="clear-signature">Clear</button>
            </div>
          </div>
        </div>`;
    } else if (f.type === "section") {
      html = `
        <div class="section-break-wrapper" style="border-bottom:${f.style?.borderBottom || '1px solid #e2e8f0'}; margin-bottom:${f.style?.marginBottom || '20px'};">
          <div class="section-break-title" contenteditable="true" style="color:${f.style?.color || 'inherit'}; font-size: 1.25rem; font-weight: 600;">${f.label}</div>
          <div class="section-break-desc" contenteditable="true" style="color: #64748b; margin-top: 4px;">${f.description || ''}</div>
        </div>
      `;
    } else if (f.type === "spacer") {
      html = `<div style="height:${f.height || '30px'};"></div>`;
    } else if (f.type === "file") {
      html = `
        <div style="${baseStyle}">
           <div style="margin-bottom:8px; display:flex; gap:15px; font-size:14px;">
              <label style="display:flex; align-items:center; gap:6px;">
                <input type="radio" checked disabled> Upload File
              </label>
              <label style="display:flex; align-items:center; gap:6px;">
                <input type="radio" disabled> Provide Path/URL
              </label>
           </div>
           <input type="file" style="width:100%; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; font-size:${fieldFontSize}; box-sizing:border-box;" disabled>
        </div>
      `;
    } else {
      html = `<div style="${baseStyle}"><input type="${f.type}" style="width:100%; padding:${inputPadding}; border:1px solid #ccc; border-radius:4px; font-size:${fieldFontSize}; box-sizing:border-box;"></div>`;
    }


    // Don't duplicate label for specific types
    if (f.type === "heading" || f.type === "richtext" || f.type === "section" || f.type === "spacer") {
      field.innerHTML = html;
    } else {
      field.innerHTML = `<label style="display:block; margin-bottom:${labelMarginBottom}; font-weight:600; font-size:${labelFontSize}; color:#333;">${f.label}</label>${html}`;
    }

    formContainer.appendChild(field);

    // Address preview toggle
    if (f.type === "address") {
      const placeholder = field.querySelector(".address-placeholder");
      const block = field.querySelector(".address-block");
      if (placeholder && block) {
        placeholder.onclick = () => {
          placeholder.style.display = "none";
          block.style.display = "block";
        };
      }
    }

    // Phone preview init
    if (f.type === "phone" && f.showCountry) {
      const pInput = field.querySelector(".phone-input");
      if (pInput && window.intlTelInput) {
        window.intlTelInput(pInput, {
          initialCountry: f.defaultCountry || "in",
          separateDialCode: true,
          allowDropdown: f.showCountry !== false,
          autoPlaceholder: f.smartPlaceholder ? "polite" : "off",
          dropdownContainer: document.body,
          utilsScript: "https://cdnjs.cloudflare.com/ajax/libs/intl-tel-input/17.0.19/js/utils.js"
        });
      }
    }

    // reCAPTCHA interaction in preview
    if (f.type === "recaptcha") {
      const checkbox = field.querySelector(".recaptcha-checkbox-wrapper");
      if (checkbox) {
        checkbox.onclick = () => checkbox.classList.toggle("checked");
      }
    }
  });

  // Add Submit Button at the end
  const submitContainer = document.createElement("div");
  submitContainer.style.marginTop = "24px";
  submitContainer.style.paddingTop = "16px";
  submitContainer.style.borderTop = "1px solid #e5e7eb";

  // Add reCAPTCHA before submit button if not already in fields
  const hasRecaptchaField = schema.fields.some(f => f.type === 'recaptcha');

  if (!hasRecaptchaField) {
    const recaptchaDiv = document.createElement("div");
    recaptchaDiv.style.marginBottom = "16px";
    recaptchaDiv.style.padding = "12px";
    recaptchaDiv.style.border = "1px solid #ccc";
    recaptchaDiv.style.borderRadius = "4px";
    recaptchaDiv.style.backgroundColor = "#f9f9f9";
    recaptchaDiv.style.textAlign = "center";
    recaptchaDiv.style.fontSize = "12px";
    recaptchaDiv.style.color = "#666";

    recaptchaDiv.innerHTML = `
      <div class="recaptcha-mockup" style="margin: 0 auto; transform: scale(0.9);">
        <div class="recaptcha-checkbox-wrapper"></div>
        <div class="recaptcha-text">I'm not a robot</div>
        <div class="recaptcha-logo-section">
          <div class="recaptcha-logo-img"></div>
          <div class="recaptcha-logo-text" style="font-size: 8px;">reCAPTCHA</div>
          <div class="recaptcha-links">Privacy - Terms</div>
        </div>
      </div>
    `;

    const checkbox = recaptchaDiv.querySelector(".recaptcha-checkbox-wrapper");
    if (checkbox) {
      checkbox.onclick = () => checkbox.classList.toggle("checked");
    }

    submitContainer.appendChild(recaptchaDiv);
  }

  const submitBtn = document.createElement("button");
  submitBtn.innerText = schema.settings.submitText || "Submit";
  submitBtn.style.width = "100%";
  submitBtn.style.padding = isMobile ? "12px" : "14px";
  submitBtn.style.backgroundColor = "#4f46e5";
  submitBtn.style.color = "white";
  submitBtn.style.border = "none";
  submitBtn.style.borderRadius = "6px";
  submitBtn.style.fontSize = fieldFontSize;
  submitBtn.style.fontWeight = "600";
  submitBtn.style.cursor = "pointer";
  submitBtn.style.transition = "background 0.2s";

  submitBtn.onmouseover = () => submitBtn.style.backgroundColor = "#4338ca";
  submitBtn.onmouseout = () => submitBtn.style.backgroundColor = "#4f46e5";

  submitBtn.onclick = async () => {

    const formElement = document.getElementById("dynamicForm");

    if (!formElement) {
      alert("Form not found");
      return;
    }

    const formData = new FormData(formElement);

    const res = await fetch("/submit", {
      method: "POST",
      body: formData
    });

    if (res.ok) {
      const result = await res.json();

      // Hide form
      formElement.style.display = 'none';

      // Show success message
      const successBox = document.getElementById('successMessage');
      if (successBox) successBox.style.display = 'block';

      // Show generated script
      const scriptBox = document.getElementById("generatedScript");
      if (scriptBox) scriptBox.innerText = result.script || result.message || '';

      // Store last submission script globally
      window.lastSubmissionData = result.script || result.message || '';

    } else {
      let errorText = 'Submission failed';
      try {
        const err = await res.json();
        if (err && err.error) {
          errorText += ': ' + err.error;
        }
      } catch (_e) {
        // ignore parse failures
      }
      alert(errorText);
    }
  };


  submitContainer.appendChild(submitBtn);
  formContainer.appendChild(submitContainer);
}

// ================== TAB NAVIGATION ==================
function showTab(tabId) {
  document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));

  const targetContent = document.getElementById(tabId);
  if (targetContent) targetContent.classList.add('active');

  if (jobsRefreshTimer) {
    clearInterval(jobsRefreshTimer);
    jobsRefreshTimer = null;
  }

  // Find which nav item should be active
  const navs = document.querySelectorAll('.nav-item');
  if (tabId === 'build') navs[0].classList.add('active');
  if (tabId === 'share') {
    navs[1].classList.add('active');
    const formUrl = window.location.origin + "/form";
    const urlBox = document.querySelector(".share-url-text");
    if (urlBox) urlBox.innerText = formUrl;

    // Update QR Code
    const qrImg = document.querySelector("#share img");
    if (qrImg) {
      qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(formUrl)}`;
    }
  }
  if (tabId === 'result') {
    navs[2].classList.add('active');
    loadSubmissions();
  }
  if (tabId === 'jobs') {
    navs[3].classList.add('active');
    loadJobs();
    jobsRefreshTimer = setInterval(() => {
      if (document.getElementById('jobs').classList.contains('active')) {
        loadJobs();
      }
    }, 20000);
  }

}

function openDirBrowser(index) {
  currentDirIndex = index;
  currentFileFieldId = null;
  loadDirectory(".");
  document.getElementById("dirBrowser").style.display = "block";
}

function openFileBrowser(fieldId) {
  currentFileFieldId = fieldId;
  currentDirIndex = null;
  loadDirectory(".");
  document.getElementById("dirBrowser").style.display = "block";
}

function closeDirBrowser() {
  document.getElementById("dirBrowser").style.display = "none";
}


function copyLink() {
  const url = window.location.origin + "/form";
  navigator.clipboard.writeText(url).then(() => {
    const btn = document.querySelector(".copy-btn-enhanced");
    if (btn) {
      const originalText = btn.innerText;
      btn.innerText = "Copied!";
      setTimeout(() => { btn.innerText = originalText; }, 2000);
    } else {
      alert("Form link copied!");
    }
  });
}

function activateTabFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (tab && ['build', 'share', 'result', 'jobs'].includes(tab)) {
    showTab(tab);
  }
}

window.addEventListener('DOMContentLoaded', activateTabFromUrl);

async function suggestModules(input, index) {
  const query = input.value.toLowerCase();

  const res = await fetch('/modules');
  const modules = await res.json();

  const filtered = modules.filter(m => m.toLowerCase().includes(query));

  const box = document.getElementById(`module_suggestions_${index}`);
  box.innerHTML = filtered.slice(0, 10).map(m =>
    `<div onclick="selectModule('${m}', ${index})">${m}</div>`
  ).join('');
}

function selectModule(module, index) {
  document.getElementById(`modules_${index}`).value = module;
  document.getElementById(`module_suggestions_${index}`).innerHTML = '';
}
// ======= RESULTS FETCHING =======
// ======= RESULTS FETCHING =======
async function loadSubmissions() {
  const container = document.getElementById("submissions-list");
  try {
    const response = await fetch("/submissions");
    const data = await response.json();

    if (!data || data.length === 0) {
      container.innerHTML = `
        <div class="empty-results">
          <div style="font-size:48px; margin-bottom:20px; opacity:0.6;">�</div>
          <h3>No submissions yet</h3>
          <p>Share your form to start collecting data. Once you have submissions, they will appear here.</p>
        </div>`;
      return;
    }

    // --- Statistics Calculation ---
    // Mocking some stats since we only store raw data
    const totalSubmissions = data.length;
    const statsHtml = `
    <div class="result-stat-cards">
    <div class="stat-card">
    <h4>Total Submissions</h4>
    <div class="value">${totalSubmissions}</div>
    </div>
    </div>
    `;

    // --- Table Generation ---
    const allKeys = new Set();
    data.forEach(sub => Object.keys(sub).forEach(k => allKeys.add(k)));

    // keys to exclude
    const excludedKeys = ['g-recaptcha-response'];
    excludedKeys.forEach(k => allKeys.delete(k));

    // Remove submitted_at from set to add it manually at the start
    allKeys.delete('submitted_at');
    const keys = ['submitted_at', ...Array.from(allKeys).sort()];

    // Pretty key formatter
    const formatKey = (k) => k.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());

    // Helper to render cell content
    const renderCell = (val) => {
      if (val === undefined || val === null || val === "") return '<span style="color:#ccc;">-</span>';
      if (typeof val === 'object') {
        // If it's a file upload object (from our file input logic earlier which might store objects)
        // Or if it's just a raw object
        return JSON.stringify(val);
      }
      return val;
    };

    const tableHtml = `
      <div class="results-dashboard">
        <div class="results-table-container">
          <table class="results-table">
            <thead>
              <tr>
                <th style="width: 50px;">#</th>
                ${keys.map(k => `<th>${formatKey(k)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${data.map((sub, idx) => `
                <tr>
                  <td style="color:#64748b;">${idx + 1}</td>
                  ${keys.map(k => `<td>${renderCell(sub[k])}</td>`).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    container.innerHTML = statsHtml + tableHtml;

  } catch (error) {
    console.error("Error loading submissions:", error);
    container.innerHTML = `<div style="color:#ef4444; background:#fef2f2; padding:20px; border-radius:8px; text-align:center;">Failed to load submissions. Please try again later.</div>`;
  }
}

function filterJobs(filter) {
  document.querySelectorAll('.job-filter-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.filter === filter);
    btn.style.backgroundColor = btn.dataset.filter === filter ? '#4f46e5' : '#fff';
    btn.style.color = btn.dataset.filter === filter ? '#fff' : '#374151';
  });
  const rows = document.querySelectorAll('.jobs-table tbody tr');
  rows.forEach(row => {
    const status = row.dataset.status;
    row.style.display = (filter === 'all' || status === filter) ? '' : 'none';
  });
}

async function loadJobs() {
  const container = document.getElementById('jobs-list');
  const statusBadge = document.getElementById('jobs-status-badge');

  container.innerHTML = '<div style="text-align:center; padding:40px; color:#64748b;">Loading jobs…</div>';
  statusBadge.innerText = '';

  try {
    const res = await fetch('/jobs');
    if (!res.ok) throw new Error('Failed to fetch jobs');
    const jobs = await res.json();

    if (!jobs || jobs.length === 0) {
      container.innerHTML = `
        <div style="text-align:center; padding:60px; color:#64748b;">
          <div style="font-size:48px; margin-bottom:20px;">🖥️</div>
          <h3>No jobs found</h3>
          <p>Submit a job from the live form to see it here.</p>
        </div>`;
      statusBadge.innerText = '0 jobs found';
      return;
    }

    const total = jobs.length;
    const running = jobs.filter(job => job.status === 'RUNNING').length;
    const pending = jobs.filter(job => job.status === 'PENDING').length;
    const completed = jobs.filter(job => job.status === 'COMPLETED' || job.status === 'COMPLETED+').length;

    statusBadge.innerText = `${total} jobs · ${running} running · ${pending} pending · ${completed} finished`;

    const tableHtml = `
      <div class="results-table-container">
        <table class="results-table jobs-table" style="width:100%; border-collapse:collapse;">
          <thead>
            <tr>
              <th style="width:55px; text-align:left;">Job ID</th>
              <th>Name</th>
              <th>Location</th>
              <th>Partition</th>
              <th>Time Limit</th>
              <th>Time Left</th>
              <th>Status</th>
              <th>Resources</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${jobs.map(job => {
              const color = {
                'RUNNING': '#22c55e',
                'PENDING': '#f59e0b',
                'COMPLETED': '#3b82f6',
                'CANCELLED': '#ef4444',
                'FAILED': '#ef4444'
              }[job.status.toUpperCase()] || '#64748b';
              
              const resourceInfo = job.resource_usage || {};
              const resourceDisplay = resourceInfo.elapsed ? 
                `Runtime: ${resourceInfo.elapsed}<br>Memory: ${resourceInfo.max_rss || 'N/A'}` : 
                'N/A';
              
              return `
                <tr data-status="${job.status.toLowerCase()}">
                  <td>${job.job_id || '-'}</td>
                  <td>${job.name || '-'}</td>
                  <td>${job.location || '-'}</td>
                  <td>${job.partition || '-'}</td>
                  <td>${job.timelimit || '-'}</td>
                  <td>${job.timeleft || '-'}</td>
                  <td><span style="display:inline-flex; align-items:center; gap:6px; padding:6px 10px; border-radius:999px; font-weight:700; color:white; background:${color};">${job.status}</span></td>
                  <td style="font-size:12px;">${resourceDisplay}</td>
                  <td style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                    <button onclick="showJobDetails('${job.job_id}')" style="padding:6px 10px; border:none; border-radius:6px; background:#2563eb; color:white; cursor:pointer;">Details</button>
                    ${job.cancelable ? `<button onclick="cancelJob('${job.job_id}')" style="padding:6px 10px; border:none; border-radius:6px; background:#dc2626; color:white; cursor:pointer;">Cancel</button>` : ''}
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;

    container.innerHTML = tableHtml;
    filterJobs(document.querySelector('.job-filter-btn.active')?.dataset.filter || 'all');
  } catch (error) {
    console.error('Error loading jobs:', error);
    container.innerHTML = `<div style="color:#ef4444; background:#fef2f2; padding:20px; border-radius:8px; text-align:center;">Unable to load job status. ${error.message}</div>`;
  }
}

function toggleAutoRefresh() {
  const btn = document.getElementById('auto-refresh-btn');
  autoRefreshEnabled = !autoRefreshEnabled;
  
  if (autoRefreshEnabled) {
    btn.textContent = 'Auto Refresh: ON';
    btn.style.background = '#22c55e';
    btn.style.color = 'white';
    jobsRefreshTimer = setInterval(() => {
      if (document.getElementById('jobs').style.display !== 'none') {
        loadJobs();
      }
    }, 30000); // Refresh every 30 seconds
  } else {
    btn.textContent = 'Auto Refresh: OFF';
    btn.style.background = '#f3f4f6';
    btn.style.color = '#374151';
    if (jobsRefreshTimer) {
      clearInterval(jobsRefreshTimer);
      jobsRefreshTimer = null;
    }
  }
}

async function cancelJob(jobId) {
  if (!jobId || !confirm(`Cancel job ${jobId}?`)) return;
  try {
    const res = await fetch('/cancel-job', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job_id: jobId })
    });
    if (!res.ok) throw new Error('Cancel request failed');
    await loadJobs();
  } catch (error) {
    alert('Unable to cancel job: ' + error.message);
  }
}

async function showJobDetails(jobId) {
  if (!jobId) return;
  const modal = document.getElementById('job-details-modal');
  const content = document.getElementById('job-details-content');
  const title = document.getElementById('job-details-title');
  const summary = document.getElementById('job-details-summary');
  const statusBadge = document.getElementById('job-details-status');
  const badge = document.getElementById('job-details-badge');
  const timeline = document.getElementById('job-details-timeline');
  const paths = document.getElementById('job-details-paths');
  const formBox = document.getElementById('job-details-form');
  const usage = document.getElementById('job-details-usage');

  title.innerText = `Job Details — ${jobId}`;
  summary.innerHTML = `<div><strong>Job ID:</strong> ${jobId}</div>`;
  statusBadge.innerText = 'Loading...';
  badge.innerText = '';
  timeline.innerHTML = '';
  paths.innerText = '';
  formBox.innerText = '';
  usage.innerText = '';

  modal.style.display = 'flex';

  try {
    const res = await fetch(`/job-details?job_id=${encodeURIComponent(jobId)}`);
    if (!res.ok) throw new Error('Failed to load details');
    const data = await res.json();

    statusBadge.innerText = data.status || 'N/A';
    badge.innerText = data.application ? `Application: ${data.application}` : 'Application unknown';
    summary.innerHTML = `
      <div><strong>Name:</strong> ${data.job_name || 'N/A'}</div>
      <div><strong>Partition:</strong> ${data.partition || 'N/A'}</div>
      <div><strong>Workdir:</strong> ${data.workdir || 'N/A'}</div>
      <div><strong>Input file:</strong> ${data.input_file || 'N/A'}</div>
    `;

    if (Array.isArray(data.timeline)) {
      timeline.innerHTML = data.timeline.map(item => `<li><strong>${item.state}</strong> — ${item.time}</li>`).join('');
    }

    paths.innerText = `Output: ${data.output_path || 'N/A'}\nError: ${data.error_path || 'N/A'}\nScript: ${data.script_path || 'N/A'}`;

    // Add download buttons
    const downloadsDiv = document.getElementById('job-details-downloads');
    downloadsDiv.innerHTML = '';
    if (data.output_path) {
      downloadsDiv.innerHTML += `<button onclick="downloadJobOutput('${jobId}', 'output')" style="padding:8px 12px; border:1px solid #d1d5db; border-radius:6px; background:#2563eb; color:white; cursor:pointer;">Download Output</button>`;
    }
    if (data.error_path) {
      downloadsDiv.innerHTML += `<button onclick="downloadJobOutput('${jobId}', 'error')" style="padding:8px 12px; border:1px solid #d1d5db; border-radius:6px; background:#dc2626; color:white; cursor:pointer;">Download Error</button>`;
    }

    // Display resource usage summary
    const resourceSummary = document.getElementById('job-details-resource-summary');
    if (data.resource_usage && Object.keys(data.resource_usage).length > 0) {
      const usage = data.resource_usage;
      resourceSummary.innerHTML = `
        <div style="background:#f0f9ff; border:1px solid #0ea5e9; border-radius:8px; padding:12px;">
          <h4 style="margin:0 0 8px 0; color:#0c4a6e; font-size:14px;">Runtime</h4>
          <div style="font-size:18px; font-weight:600; color:#0c4a6e;">${usage.elapsed_time || 'N/A'}</div>
        </div>
        <div style="background:#fef3c7; border:1px solid #f59e0b; border-radius:8px; padding:12px;">
          <h4 style="margin:0 0 8px 0; color:#92400e; font-size:14px;">Peak Memory</h4>
          <div style="font-size:18px; font-weight:600; color:#92400e;">${usage.max_rss || 'N/A'}</div>
        </div>
        <div style="background:#f0fdf4; border:1px solid #22c55e; border-radius:8px; padding:12px;">
          <h4 style="margin:0 0 8px 0; color:#166534; font-size:14px;">CPU Time</h4>
          <div style="font-size:18px; font-weight:600; color:#166534;">${usage.cpu_time || 'N/A'}</div>
        </div>
        <div style="background:#fef2f2; border:1px solid #ef4444; border-radius:8px; padding:12px;">
          <h4 style="margin:0 0 8px 0; color:#991b1b; font-size:14px;">Resources</h4>
          <div style="font-size:14px; color:#991b1b;">${usage.allocated_tres || 'N/A'}</div>
        </div>
      `;
    } else {
      resourceSummary.innerHTML = '<div style="grid-column: span 4; text-align: center; color: #64748b; padding: 20px;">Resource usage data not available yet</div>';
    }
    
    if (data.usage && data.usage.length) {
      usage.innerText = data.usage.map(u => JSON.stringify(u, null, 2)).join('\n\n');
    } else {
      usage.innerText = 'Detailed usage statistics will appear here once the job completes.';
    }
  } catch (err) {
    statusBadge.innerText = 'Error';
    badge.innerText = err.message;
  }
}

function closeJobDetails() {
  document.getElementById('job-details-modal').style.display = 'none';
}

async function downloadJobOutput(jobId, type) {
  try {
    const response = await fetch(`/download-output?job_id=${encodeURIComponent(jobId)}&type=${type}`);
    if (!response.ok) {
      const error = await response.json();
      alert(`Download failed: ${error.error}`);
      return;
    }

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `job_${jobId}_${type}.txt`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  } catch (error) {
    alert(`Download failed: ${error.message}`);
  }
}

// Clean up auto-refresh on page unload
window.addEventListener('beforeunload', () => {
  if (jobsRefreshTimer) {
    clearInterval(jobsRefreshTimer);
  }
});

async function loadDirectory(path) {
  const res = await fetch(`/list-dir?path=${encodeURIComponent(path)}`);
  const data = await res.json();

  const container = document.getElementById("dirList");
  container.innerHTML = "";

  // Show current path
  const header = document.createElement("div");
  const modeText = currentFileFieldId !== null ? "Select File" : "Select Directory";
  header.innerHTML = `<b>${modeText} - Path:</b> ${data.current_path}`;
  header.style.marginBottom = "10px";
  container.appendChild(header);

  // Back button
  if (path && path !== "root") {
    const backBtn = document.createElement("button");
    backBtn.innerText = "⬅ Back";
    backBtn.onclick = () => {
      const parent = path.substring(0, path.lastIndexOf('/')) || "";
      loadDirectory(parent);
    };
    backBtn.style.cssText = "padding:8px 12px; margin-bottom:10px; background:#f1f5f9; border:1px solid #ddd; border-radius:4px; cursor:pointer;";
    container.appendChild(backBtn);
  }

  // List directories and files
  data.items.forEach(item => {
    const div = document.createElement("div");
    div.style.cssText = "cursor:pointer; padding:8px; margin:2px 0; border:1px solid #e2e8f0; border-radius:4px; display:flex; justify-content:space-between; align-items:center;";

    const nameSpan = document.createElement("span");
    if (item.is_dir) {
      nameSpan.innerText = "📁 " + item.name;
    } else {
      nameSpan.innerText = "📄 " + item.name;
    }
    div.appendChild(nameSpan);

    // Select button
    const selectBtn = document.createElement("button");
    if (currentFileFieldId !== null) {
      // File selection mode
      if (item.is_dir) {
        selectBtn.innerText = "Open";
        selectBtn.onclick = (e) => {
          e.stopPropagation();
          loadDirectory(item.path);
        };
      } else {
        selectBtn.innerText = "Select";
        selectBtn.onclick = (e) => {
          e.stopPropagation();
          const inputFileField = document.getElementById(currentFileFieldId);
          if (inputFileField) {
            inputFileField.value = item.path;
          }
          closeDirBrowser();
        };
      }
    } else {
      // Directory selection mode (for workdir)
      selectBtn.innerText = "Select";
      selectBtn.onclick = (e) => {
        e.stopPropagation();
        const workdirInput = document.getElementById(`dir_${currentDirIndex}`);
        if (workdirInput) {
          workdirInput.value = item.path || item.name;
        }
        closeDirBrowser();
      };
    }
    selectBtn.style.cssText = "padding:4px 8px; background:#4f46e5; color:white; border:none; border-radius:4px; cursor:pointer;";
    div.appendChild(selectBtn);

    // Directory navigation
    if (item.is_dir) {
      div.onclick = () => {
        if (item.path) {
          loadDirectory(item.path);
        } else {
          loadDirectory(item.name); // root paths
        }
      };
    }

    container.appendChild(div);
  });
}

function selectDir(path) {
  // Legacy function, not used in new implementation
}

// ======= APPLICATION CHANGE HANDLER =======
function handleAppChange(app, container) {
  const dynamicContainer = container.querySelector('#app-dynamic-fields');
  if (!dynamicContainer) return;

  dynamicContainer.innerHTML = '';

  if (app === 'HMMER') {
    dynamicContainer.innerHTML = `
      <h4 style="margin: 20px 0 10px 0; font-size: 14px; color: #666; font-weight: 600;">HMMER Settings</h4>

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Input Sequence Alignment File</label>
      <div style="display:flex; gap:8px; align-items:center; margin-bottom:15px;">
        <input type="text" id="alignment_file_field" name="alignment_file" placeholder="/path/to/alignment.sto" style="flex:1; padding:10px; border:1px solid #ddd; border-radius:4px;">
        <button type="button" onclick="openFileBrowser('alignment_file_field')" style="padding:8px 12px; background:#4f46e5; color:white; border:none; border-radius:4px; cursor:pointer;">Browse</button>
      </div>

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Output HMM Filename</label>
      <input type="text" name="output_hmm" placeholder="model.hmm" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">HMM File Status</label>
      <input type="text" name="hmm_status" placeholder="create new" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Hmmbuild Algorithm</label>
      <input type="text" name="hmm_algorithm" placeholder="--amino" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Sequence Database</label>
      <div style="display:flex; gap:8px; align-items:center; margin-bottom:15px;">
        <input type="text" id="sequence_database_field" name="sequence_database" placeholder="/path/to/db.fa" style="flex:1; padding:10px; border:1px solid #ddd; border-radius:4px;">
        <button type="button" onclick="openFileBrowser('sequence_database_field')" style="padding:8px 12px; background:#4f46e5; color:white; border:none; border-radius:4px; cursor:pointer;">Browse</button>
      </div>

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">E-Value</label>
      <input type="text" name="evalue" placeholder="1e-5" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Bit Score</label>
      <input type="text" name="bit_score" placeholder="50" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Log FileName</label>
      <input type="text" name="log_file" placeholder="hmmsearch.log" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Number of Nodes</label>
      <input type="text" name="nodes" placeholder="1" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Processors Per Node</label>
      <input type="text" name="taskspernode" placeholder="2" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Output Directory</label>
      <input type="text" name="workdir" placeholder="/path/to/output" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">
    `;
  } else if (app === 'GROMACS') {
    dynamicContainer.innerHTML = `
      <h4 style="margin: 20px 0 10px 0; font-size: 14px; color: #666; font-weight: 600;">GROMACS Settings</h4>

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">TPR File</label>
      <input type="text" name="input_file" placeholder="/path/to/topol.tpr" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Extra Arguments</label>
      <input type="text" name="arguments" placeholder="-v" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">
    `;
  } else if (app === 'LAMMPS') {
    dynamicContainer.innerHTML = `
      <h4 style="margin: 20px 0 10px 0; font-size: 14px; color: #666; font-weight: 600;">LAMMPS Settings</h4>

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Input Script</label>
      <input type="text" name="input_file" placeholder="/path/to/input.lmp" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Arguments</label>
      <input type="text" name="arguments" placeholder="" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">
    `;
  } else if (app === 'NAMD') {
    dynamicContainer.innerHTML = `
      <h4 style="margin: 20px 0 10px 0; font-size: 14px; color: #666; font-weight: 600;">NAMD Settings</h4>

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Config File</label>
      <input type="text" name="input_file" placeholder="/path/to/config.namd" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">
    `;
  } else if (app === 'OpenFOAM') {
    dynamicContainer.innerHTML = `
      <h4 style="margin: 20px 0 10px 0; font-size: 14px; color: #666; font-weight: 600;">OpenFOAM Settings</h4>

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Case Directory</label>
      <input type="text" name="workdir" placeholder="/path/to/case" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">
    `;
  } else if (app === 'WRF-ARW') {
    dynamicContainer.innerHTML = `
      <h4 style="margin: 20px 0 10px 0; font-size: 14px; color: #666; font-weight: 600;">WRF-ARW Settings</h4>

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">namelist.input</label>
      <input type="text" name="input_file" placeholder="/path/to/namelist.input" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">
    `;
  } else if (app === 'HMMER') {
    dynamicContainer.innerHTML = `
      <h4 style="margin: 20px 0 10px 0; font-size: 14px; color: #666; font-weight: 600;">HMMER Settings</h4>

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">HMM File (.hmm)</label>
      <input type="text" name="hmm_file" placeholder="/path/globins4.hmm" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">FASTA File (.fa)</label>
      <input type="text" name="fasta_file" placeholder="/path/globins45.fa" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">
    `;
  } else if (app === 'MEME') {
    dynamicContainer.innerHTML = `
      <h4 style="margin: 20px 0 10px 0; font-size: 14px; color: #666; font-weight: 600;">MEME Settings</h4>

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Sequence File</label>
      <input type="text" name="sequence_file" placeholder="/path/to/sequence.fasta" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Output Directory</label>
      <input type="text" name="output_dir" placeholder="/path/to/meme_out" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Output Format</label>
      <input type="text" name="output_format" placeholder="HTML" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Minimum Sites</label>
      <input type="text" name="min_sites" placeholder="2" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">E-Value Threshold</label>
      <input type="text" name="evalue_threshold" placeholder="0.05" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Maximum Sites</label>
      <input type="text" name="max_sites" placeholder="17" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Minimum Width</label>
      <input type="text" name="min_width" placeholder="6" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Maximum Width</label>
      <input type="text" name="max_width" placeholder="50" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Maximum Motifs</label>
      <input type="text" name="max_motifs" placeholder="3" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Negative Sequence File</label>
      <input type="text" name="negative_file" placeholder="/path/to/negative.fasta" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Background Markov Model</label>
      <input type="text" name="background_model" placeholder="/path/to/background.model" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">DNA Search</label>
      <input type="text" name="dna_search" placeholder="DNA" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">
    `;
  } else if (app === 'MUMmer') {
    dynamicContainer.innerHTML = `
      <h4 style="margin: 20px 0 10px 0; font-size: 14px; color: #666; font-weight: 600;">MUMmer Settings</h4>

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Input FASTA File</label>
      <input type="text" name="input_file" placeholder="/path/to/input.fasta" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">

      <label style="display: block; margin-bottom: 8px; font-weight: 600; font-size: 12px; color: #444;">Extra Arguments</label>
      <input type="text" name="arguments" placeholder="-maxmatch" style="width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-bottom: 15px;">
    `;
  }
  // Add more applications as needed
}

// ======= BUILDER FILE UPLOAD =======
function handleBuilderUpload(input, index, type) {
  if (input.files && input.files[0]) {
    const file = input.files[0];
    const formData = new FormData();
    formData.append('file', file);

    // Show loading state
    const parent = input.closest('.form-element-wrapper') || input.parentElement;
    const loader = document.createElement('div');
    loader.innerText = 'Uploading...';
    loader.style.fontSize = '12px';
    loader.style.color = '#4f46e5';
    loader.style.fontWeight = '600';
    loader.style.marginTop = '8px';
    loader.style.textAlign = 'center';
    parent.appendChild(loader);

    fetch('/upload', {
      method: 'POST',
      body: formData
    })
      .then(response => {
        if (!response.ok) {
          throw new Error('Upload failed with status: ' + response.status);
        }
        return response.json();
      })
      .then(data => {
        loader.remove();
        if (data.url) {
          // Update schema
          if (type === 'signature') {
            schema.fields[index].value = data.url;
          } else {
            schema.fields[index].src = data.url;
          }

          // Find and re-render the correct field wrapper
          const allWrappers = document.querySelectorAll('.form-element-wrapper');
          const wrapper = allWrappers[index];

          if (wrapper) {
            renderField(wrapper, schema.fields[index], index);

            // Show success message
            const successMsg = document.createElement('div');
            successMsg.innerText = '✓ Upload successful!';
            successMsg.style.fontSize = '12px';
            successMsg.style.color = '#10b981';
            successMsg.style.fontWeight = '600';
            successMsg.style.marginTop = '8px';
            successMsg.style.textAlign = 'center';
            wrapper.appendChild(successMsg);

            setTimeout(() => {
              if (successMsg.parentElement) {
                successMsg.remove();
              }
            }, 3000);
          }
        } else {
          alert('Upload failed: No URL returned');
        }
      })
      .catch(err => {
        console.error('Upload error:', err);
        loader.remove();
        alert('Error uploading file: ' + err.message);
      });
  }
}

function triggerUpload(btn, index) {
  // Reset src to empty to re-render as file input
  schema.fields[index].src = '';
  const wrapper = document.querySelectorAll('.form-element-wrapper')[index];
  renderField(wrapper, schema.fields[index], index);
}

function clearSignatureBuilder(btn, index) {
  schema.fields[index].value = "";
  const wrapper = document.querySelectorAll(".form-element-wrapper")[index];
  renderField(wrapper, schema.fields[index], index);
}

function toggleFileModeBuilder(index, mode) {
  const uploadDiv = document.getElementById(`builder-container-upload-${index}`);
  const pathDiv = document.getElementById(`builder-container-path-${index}`);
  if (mode === 'upload') {
    if (uploadDiv) uploadDiv.style.display = 'block';
    if (pathDiv) pathDiv.style.display = 'none';
  } else {
    if (uploadDiv) uploadDiv.style.display = 'none';
    if (pathDiv) pathDiv.style.display = 'block';
  }
}

function handleBuilderPath(input, index, type) {
  const url = input.value;
  if (url) {
    if (type === 'signature') {
      schema.fields[index].value = url;
    } else {
      schema.fields[index].src = url;
    }
    // Re-render
    const wrapper = document.querySelectorAll('.form-element-wrapper')[index];
    renderField(wrapper, schema.fields[index], index);
  }
}

// Live image preview when typing/pasting a URL in builder path mode
function previewBuilderImagePath(input, index) {
  const url = input.value.trim();
  const previewDiv = document.getElementById(`builder-path-preview-${index}`);
  const previewImg = document.getElementById(`builder-path-img-${index}`);

  if (!previewDiv || !previewImg) return;

  if (url) {
    previewImg.src = url;
    previewDiv.style.display = 'block';
    // Save to schema so it's included when saved
    if (schema.fields[index]) {
      schema.fields[index].src = url;
    }
    // On error, hide the preview
    previewImg.onerror = () => {
      previewDiv.style.display = 'none';
    };
    previewImg.onerror = null; // reset before setting again
    previewImg.onerror = () => { previewDiv.style.display = 'none'; };
  } else {
    previewDiv.style.display = 'none';
    previewImg.src = '';
    if (schema.fields[index]) {
      schema.fields[index].src = '';
    }
  }
}

// ======= HPC FIELD FACTORY =======
/**
 * Creates a structured HPC Job Configuration field object.
 * @param {string} type - One of: system, application, jobname, projectid,
 *                        qos, nodes, walltime, binding, taskspernode,
 *                        threadspertask, taskspergpu
 * @returns {Object} field - A field descriptor compatible with the form schema
 */
function createHPCField(type) {
  let field = {
    type: type,
    label: "",
    required: false,
    options: [],
    style: {
      color: "#000000",
      fontFamily: "'Inter', sans-serif",
      fontSize: "16px",
      fontWeight: "normal",
      textAlign: "left",
      borderRadius: "4px",
      backgroundColor: "transparent",
      padding: "0px",
      margin: "10px 0px"
    }
  };

  switch (type) {
    case "system":
      field.label = "System";
      field.options = ["Param Rudra", "HPSF", "Local Cluster"];
      break;

    case "application":
      field.label = "HPC Application";
      field.options = [
        // Bioinformatics
        "MUMmer", "HMMER", "MEME", "PHYLIP", "mpiBLAST", "ClustalW",

        // Molecular Dynamics
        "NAMD_CPU", "NAMD_GPU", "LAMMPS", "GROMACS",

        // CFD
        "OpenFOAM", "SU2",

        // Quantum / Material
        "QuantumEspresso", "Abinit", "CP2K", "NWChem",

        // Weather & Climate
        "WRF", "WPS", "ARWPost", "RegCM", "MOM", "ROMS"
      ];
      break;

    case "jobname":
      field.label = "Job Name";
      field.placeholder = "Specify a name for your job e.g test_job";
      break;

    case "projectid":
      field.label = "Project ID";
      field.placeholder = "ABC123";
      break;

    case "qos":
      field.label = "Quality of Service";
      field.options = ["normal", "high"];
      break;

    case "nodes":
      field.label = "Number of Nodes";
      field.placeholder = "e.g. 4";
      break;

    case "walltime":
      field.label = "Wallclock Time (HH:MM:SS)";
      field.placeholder = "02:00:00";
      break;

    case "binding":
      field.label = "CPU / GPU Binding";
      field.options = ["None", "CPU Binding", "GPU Binding"];
      break;

    case "taskspernode":
      field.label = "Tasks per Node";
      field.placeholder = "Specify the number of MPI ranks per node";
      break;

    case "threadspertask":
      field.label = "Threads per Task";
      field.placeholder = "How many OMP threads per task do you want to use? Max is 24 for this configuration.";
      break;

    case "taskspergpu":
      field.label = "Tasks per GPU";
      field.placeholder = "How many tasks per GPU do you want to use? e.g [0,1,2,3]";
      break;

    default:
      console.warn(`createHPCField: Unknown HPC field type "${type}"`);
      field.label = type.charAt(0).toUpperCase() + type.slice(1);
      break;
  }

  return field;
}


