import { KeycloakRealmSuffixEnum, NodeEnvEnum } from '../types/SystemEnum'

export const getKeycloakRealm = (
  agent: string,
  nodeEnv: NodeEnvEnum | string,
) => {
  switch (nodeEnv) {
    case NodeEnvEnum.production:
      return `${agent}-${KeycloakRealmSuffixEnum.production}`
    default:
      return `${agent}-${KeycloakRealmSuffixEnum.development}`
  }
}
