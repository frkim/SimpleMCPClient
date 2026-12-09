using './main.bicep'

param deploymentLocation = 'eastus'
param environmentName = 'dev'
param workloadName = 'simplemcpclient'
param owner = 'frkim'
param costCenter = 'shared'
param dataClassification = 'Public'
param image = 'mcr.microsoft.com/k8se/quickstart:latest'
param mcpAllowedHosts = ''
param requireEntraAuthentication = bool(readEnvironmentVariable('MCP_REQUIRE_AUTHENTICATION', 'true'))
param entraClientId = readEnvironmentVariable('ENTRA_CLIENT_ID')
param entraTenantId = readEnvironmentVariable('ENTRA_TENANT_ID')
param entraClientSecret = readEnvironmentVariable('ENTRA_CLIENT_SECRET')
param deployApplication = false
