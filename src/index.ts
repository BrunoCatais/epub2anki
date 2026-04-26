#!/usr/bin/env node
import { createProgram } from './infra/cli/index.js';

const program = createProgram();
program.parse();
