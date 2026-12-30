import type {
  StructuredAgentLaunchBasis,
  StructuredAgentLaunchPart
} from '../runtime/agent-session/launch/structured-agent-launch-composition'
import type {
  ClaudeStructuredLaunch,
  ClaudeStructuredSdkOptions
} from '../claude/structured/launch/claude-structured-launch-types'
import { claudeLaunchResumesTranscript } from '../claude/structured/launch/claude-structured-launch-home'
import { claudeBotSessionOptions } from '../claude/structured/launch/claude-bot-session-options'
import { withSessionMcpToolsEnv } from '../mcp-servers/session-mcp-tools'
import { claudeHome, claudeProgram, prepareClaudeEnv } from './luma-claude'

// No desktop login selection, shell overrides, project plugins or unguarded daemon reattachment.
export async function kopuClaudeLaunch(
  basis: StructuredAgentLaunchBasis,
  providerSessionId: string,
  continuesChain: boolean,
  leafUuid: string | null,
  options: ClaudeStructuredSdkOptions
): Promise<StructuredAgentLaunchPart<ClaudeStructuredLaunch>> {
  const cwd = await basis.launchDirectory()
  const home = claudeHome()
  const command = await claudeProgram()
  const resumesTranscript = await claudeLaunchResumesTranscript({
    router: undefined,
    recordHome: home,
    providerSessionId,
    claudeConfigDir: home,
    cwd,
    leafUuid,
    ephemeral: basis.readOnly !== null
  })
  if (resumesTranscript) {
    delete options.resumeSessionAt
    delete options.forkSession
  }
  const tools = await basis.toolServers(false)
  const bot = await claudeBotSessionOptions(basis, [], tools, {
    refused: { mcpConfig: false, envToDelete: [] },
    mcpServersDelivery: 'initialize'
  })
  return {
    launch: {
      pathToClaudeCodeExecutable: command,
      account: 'system',
      options: {
        ...options,
        ...bot,
        settingSources: [],
        strictMcpConfig: true,
        ...(resumesTranscript ? { resume: providerSessionId } : { sessionId: providerSessionId })
      },
      claudeConfigDir: home,
      providerSessionId,
      resumeLeafUuid: resumesTranscript ? leafUuid : null,
      resumesTranscript,
      cliFlag: async () => 'unknown',
      continuesChain,
      readOnly: basis.readOnly,
      beforeSpawn: async (_, env) => prepareClaudeEnv(env)
    },
    env: withSessionMcpToolsEnv(await basis.baseEnvironment(), tools),
    inheritedEnvToDelete: [],
    cliRuntimeCommand: command
  }
}
