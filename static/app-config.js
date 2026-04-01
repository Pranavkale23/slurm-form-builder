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
      { label: "HMM File (.hmm)", name: "hmm_file", type: "text", placeholder: "/path/to/model.hmm" },
      { label: "FASTA File", name: "fasta_file", type: "text", placeholder: "/path/to/sequences.fa" }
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
