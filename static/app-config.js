window.APPLICATION_GROUPS = {
  "Bioinformatics": ["MUMmer", "HMMER", "MEME", "PHYLIP", "mpiBLAST", "ClustalW"],
  "Molecular Dynamics": ["NAMD", "LAMMPS", "GROMACS"],
  "CFD": ["OpenFOAM", "SU2"],
  "Quantum / Material": ["QuantumEspresso", "Abinit", "CP2K", "NWChem"],
  "Weather & Climate": ["WRF-ARW", "WPS", "ARWPost", "RegCM", "MOM", "ROMS"]
};

window.APP_CONFIG = {
  "MUMmer": {
    fields: [
      { label: "Input FASTA File", name: "input_file", type: "text", placeholder: "/path/to/input.fasta" },
      { label: "Extra Arguments", name: "arguments", type: "text", placeholder: "-maxmatch" }
    ]
  },
  "HMMER": {
    fields: [
      { label: "Input Sequence Alignment File", name: "alignment_file", type: "text", placeholder: "/path/to/alignment.sto" },
      { label: "Output HMM Filename", name: "output_hmm", type: "text", placeholder: "model.hmm" },
      { label: "HMM File Status", name: "hmm_status", type: "text", placeholder: "created" },
      { label: "Hmmbuild Algorithm", name: "hmm_algorithm", type: "text", placeholder: "--amino" },
      { label: "Sequence Database", name: "sequence_database", type: "text", placeholder: "/path/to/db.fa" },
      { label: "E-Value", name: "evalue", type: "text", placeholder: "1e-5" },
      { label: "Bit Score", name: "bit_score", type: "text", placeholder: "50" },
      { label: "Log FileName", name: "log_file", type: "text", placeholder: "hmmsearch.log" },
      { label: "Number of Nodes", name: "nodes", type: "text", placeholder: "1" },
      { label: "Processors Per Node", name: "taskspernode", type: "text", placeholder: "2" },
      { label: "Output Directory", name: "workdir", type: "text", placeholder: "/path/to/output" }
    ]
  },
  "MEME": {
    fields: [
      { label: "Sequence File", name: "sequence_file", type: "text", placeholder: "/path/to/sequence.fasta" },
      { label: "Output Directory", name: "output_dir", type: "text", placeholder: "/path/to/meme_out" },
      { label: "Output Format", name: "output_format", type: "text", placeholder: "HTML" },
      { label: "Minimum Sites", name: "min_sites", type: "text", placeholder: "2" },
      { label: "E-Value Threshold", name: "evalue_threshold", type: "text", placeholder: "0.05" },
      { label: "Maximum Sites", name: "max_sites", type: "text", placeholder: "17" },
      { label: "Minimum Width", name: "min_width", type: "text", placeholder: "6" },
      { label: "Maximum Width", name: "max_width", type: "text", placeholder: "50" },
      { label: "Maximum Motifs", name: "max_motifs", type: "text", placeholder: "3" },
      { label: "Negative Sequence File", name: "negative_file", type: "text", placeholder: "/path/to/negative.fasta" },
      { label: "Background Markov Model", name: "background_model", type: "text", placeholder: "/path/to/background.model" },
      { label: "DNA Search", name: "dna_search", type: "text", placeholder: "DNA" }
    ]
  },
  "GROMACS": {
    fields: [
      { label: "TPR File", name: "input_file", type: "text", placeholder: "/path/to/file.tpr" },
      { label: "Extra Arguments", name: "arguments", type: "text", placeholder: "-v" }
    ]
  },
  "LAMMPS": {
    fields: [
      { label: "Input Script", name: "input_file", type: "text", placeholder: "/path/to/input.lmp" },
      { label: "Arguments", name: "arguments", type: "text", placeholder: "-in" }
    ]
  },
  "NAMD": {
    fields: [
      { label: "Config File", name: "input_file", type: "text", placeholder: "/path/to/config.namd" }
    ]
  },
  "OpenFOAM": {
    fields: [
      { label: "Case Directory", name: "workdir", type: "text", placeholder: "/path/to/case" }
    ]
  },
  "WRF-ARW": {
    fields: [
      { label: "namelist.input", name: "input_file", type: "text", placeholder: "/path/to/namelist.input" }
    ]
  }
};
