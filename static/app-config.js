window.APPLICATION_GROUPS = {
  "Bioinformatics": ["MUMmer", "HMMER", "MEME", "PHYLIP", "mpiBLAST", "ClustalW"],
  "Molecular Dynamics": ["NAMD", "LAMMPS", "GROMACS"],
  "CFD": ["OpenFOAM", "SU2"],
  "Quantum / Material": ["QuantumEspresso", "Abinit", "CP2K", "NWChem"]
};

window.APP_CONFIG = {
  "MEME": {
    fields: [
      { label: "Job Name", name: "job_name", type: "text", placeholder: "Enter Job Name" },
      { label: "Sequence File (FASTA)", name: "sequence_file", type: "file", placeholder: "[Enter sequence file path]" },
      { label: "Negative File", name: "neg_file", type: "file", placeholder: "[Enter negative file path]" },
      { label: "Background Model", name: "bg_model", type: "file", placeholder: "[Enter background model path]" },
      { label: "Output File", name: "output_file", type: "text", placeholder: "meme.out" },
      { label: "Parameters", name: "parameters", type: "text", placeholder: "-mod oops -nmotifs 3" },
      { label: "Number of Processors", name: "processors", type: "number", placeholder: "4" }
    ]
  },
  "RNA": {
    fields: [
      { label: "Server", name: "server", type: "text", placeholder: "hn1" },
      { label: "Job Name", name: "job_name", type: "text", placeholder: "mrna" },
      { label: "Select Input Sequence Alignment File", name: "input_sequence", type: "file", placeholder: "[Enter input path here]", mockFile: "sample_dnaseq1.fasta", mockSize: "504 B" },
      { label: "Output Reference Filename", name: "output_reference", type: "text", placeholder: "mrna-reference" },
      { label: "Select first Query Input Sequence Alignment File", name: "query_1", type: "file", placeholder: "[Enter input path here]", mockFile: "sample_dnaseq1.rNA_", mockSize: "4.01 MB" },
      { label: "Select second Query Input Sequence Alignment File", name: "query_2", type: "file", placeholder: "[Enter input path here]", mockFile: "sample_dnaseq1.rNA_", mockSize: "2 B" },
      { label: "Output Filename", name: "output_filename", type: "text", placeholder: "mrna.out" },
      { label: "Output Format", name: "output_format", type: "select", options: ["sam"] },
      { label: "Number of nodes", name: "nodes", type: "select", options: Array.from({ length: 50 }, (_, i) => String(i + 1)) },
      { label: "Processes Per Node", name: "tasks_per_node", type: "select", options: Array.from({ length: 12 }, (_, i) => String(i + 1)) },
      { label: "Output Directory", name: "workdir", type: "text", placeholder: "[Default]" }
    ]
  },
  "MUMmer": {
    fields: [
      { label: "Input FASTA File", name: "input_file", type: "file", placeholder: "/path/to/input.fasta" },
      { label: "Extra Arguments", name: "arguments", type: "text", placeholder: "-maxmatch" }
    ]
  },
  "HMMER": {
    fields: [
      { label: "Input Sequence Alignment File", name: "alignment_file", type: "file", placeholder: "/path/to/alignment.sto" },
      { label: "Output HMM Filename", name: "output_hmm", type: "text", placeholder: "model.hmm" },
      { label: "HMM File Status", name: "hmm_status", type: "text", placeholder: "created" },
      { label: "Hmmbuild Algorithm", name: "hmm_algorithm", type: "text", placeholder: "--amino" },
      { label: "Sequence Database", name: "sequence_database", type: "file", placeholder: "/path/to/db.fa" },
      { label: "E-Value", name: "evalue", type: "text", placeholder: "1e-5" },
      { label: "Bit Score", name: "bit_score", type: "text", placeholder: "50" },
      { label: "Log FileName", name: "log_file", type: "text", placeholder: "hmmsearch.log" },
      { label: "Number of Nodes", name: "nodes", type: "text", placeholder: "1" },
      { label: "Processors Per Node", name: "taskspernode", type: "text", placeholder: "2" },
      { label: "Output Directory", name: "workdir", type: "text", placeholder: "/path/to/output" }
    ]
  },
  "GROMACS": {
    fields: [
      { label: "Server", name: "server", type: "text", placeholder: "hn1" },
      { label: "Job Name", name: "job_name", type: "text", placeholder: "gromacs" },
      { label: "Input tpr File", name: "input_file", type: "file", placeholder: "[Enter input path here]" },
      { label: "Number of Nodes", name: "nodes", type: "select", options: Array.from({ length: 60 }, (_, i) => String(i + 1)) },
      { label: "Processors per node", name: "tasks_per_node", type: "select", options: Array.from({ length: 12 }, (_, i) => String(i + 1)) },
      { label: "Output File", name: "output_file", type: "text", placeholder: "gromacs.out" },
      { label: "Output Directory", name: "workdir", type: "text", placeholder: "[Default]" }
    ]
  },
  "LAMMPS": {
    fields: [
      { label: "Input Script", name: "input_file", type: "file", placeholder: "/path/to/input.lmp" },
      { label: "Arguments", name: "arguments", type: "text", placeholder: "-in" }
    ]
  },
  "NAMD": {
    fields: [
      { label: "Config File", name: "input_file", type: "file", placeholder: "/path/to/config.namd" }
    ]
  },
  "OpenFOAM": {
    fields: [
      { label: "Case Directory", name: "workdir", type: "text", placeholder: "/path/to/case" }
    ]
  },
  "WRF-ARW": {
    fields: [
      { label: "namelist.input", name: "input_file", type: "file", placeholder: "/path/to/namelist.input" }
    ]
  }
};
